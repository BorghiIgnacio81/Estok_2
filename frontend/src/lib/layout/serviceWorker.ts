// =============================================================================
// PWA · SERVICE WORKER + DETECCIÓN DE NUEVA VERSIÓN
// Extraído de layouts/BaseLayout.astro (Fase A · refactor preventivo).
//
// BUILD ID: el SW se registra como `/sw.js?v=<VITE_APP_BUILD_ID>`. Al cambiar el
// build en cada despliegue cambia la URL del script → el navegador instala un SW
// NUEVO (sw.js usa ese `?v=` como nombre de caché) → en `activate` borra las
// cachés viejas. Resultado: la caché de assets se invalida sola en cada deploy,
// sin subir CACHE_VERSION a mano.
//
// EL AVISO VISUAL NO SE DIBUJA ACÁ: lo centraliza `actualizacionDisponible.ts`
// (singleton), compartido con `redeploy.ts`. Acá sólo se decide SI corresponde
// avisar, evitando el bucle de actualización:
//   · PRIMERA instalación limpia (sin `navigator.serviceWorker.controller`
//     previo) → se registra en silencio, sin cartel ni listeners de cambio;
//   · si la página ya está controlada por el SW actualizado → no se avisa;
//   · si el bundle de la página ya es el del SW waiting → se activa en
//     silencio (sin cartel ni recarga);
//   · si el usuario ya aplicó ese build en esta pestaña → no se vuelve a avisar;
//   · al pulsar «Actualizar ahora» se envía SKIP_WAITING al worker en espera y
//     se recarga UNA sola vez cuando llega `controllerchange`.
// =============================================================================

import { APP_BUILD_ID, buildIdDeServiceWorker } from './buildInfo';
import {
  actualizacionAceptada,
  actualizacionYaAplicada,
  limpiarBuildAplicada,
  mostrarBannerActualizacion,
  recargarPagina,
} from './actualizacionDisponible';

/** Cada cuánto se fuerza la comprobación de un SW nuevo (ms). */
const INTERVALO_VERIFICACION_SW = 60_000;

/**
 * Si el Service Worker nuevo quedó en `waiting`, decide si corresponde mostrar
 * el cartel ÚNICO o activarlo en silencio. Lo llaman los tres puntos de
 * detección (updatefound, carga inicial y chequeo periódico).
 */
function avisarActualizacionDisponible(registro: ServiceWorkerRegistration): void {
  const waiting = registro.waiting;

  if (!waiting) {
    // Ya no hay actualización pendiente (se activó o nunca hubo): nada que
    // avisar y se descarta el recuerdo de una aplicación anterior.
    limpiarBuildAplicada();
    return;
  }

  const controlador = navigator.serviceWorker.controller;
  // Primera instalación del SW: no hay versión anterior que actualizar.
  if (!controlador) return;

  const buildNuevo = buildIdDeServiceWorker(waiting.scriptURL) ?? APP_BUILD_ID;
  const buildControlador = buildIdDeServiceWorker(controlador.scriptURL);

  // La página YA está bajo el control del SW actualizado: no volver a alertar.
  if (buildControlador && buildControlador === buildNuevo) {
    limpiarBuildAplicada();
    return;
  }

  // La página ya corre esta misma compilación: sólo falta que el SW tome el
  // control. Se activa en silencio (sin cartel ni recarga) para no ciclar.
  if (buildNuevo === APP_BUILD_ID) {
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return;
  }

  // El usuario ya aceptó este build en esta pestaña (sessionStorage sobrevive
  // la recarga): no se lo vuelve a interrumpir.
  if (actualizacionYaAplicada(buildNuevo)) {
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return;
  }

  mostrarBannerActualizacion({
    build: buildNuevo,
    // El botón «Actualizar ahora» pide al SW nuevo que tome el control; la
    // recarga la coordina el singleton (controllerchange + respaldo seguro).
    aplicar: () => {
      const objetivo = registro.waiting || registro.installing;
      if (!objetivo) {
        // El SW ya no está esperando (p. ej. otro cliente lo activó): recargar
        // es suficiente para quedar en la versión nueva.
        recargarPagina();
        return;
      }
      objetivo.postMessage({ type: 'SKIP_WAITING' });
    },
  });
}


// =============================================================================
// REGISTRO DEL SW + TRES PUNTOS DE DETECCIÓN DE UN SW NUEVO
// =============================================================================

if ('serviceWorker' in navigator) {
  // ¿La página YA estaba controlada por un Service Worker ANTES de registrar?
  //   · true  → hay una versión anterior activa: los cambios del SW se avisan.
  //   · false → PRIMERA instalación limpia (usuario nuevo): se registra en
  //     silencio, sin listeners de cambio ni verificación periódica, para no
  //     mostrar el cartel de «nueva versión» en el primer ingreso.
  // El chequeo va ANTES de registrar: `sw.js` hace `clients.claim()` en su
  // `activate`, así que consultar `controller` después haría que la primera
  // instalación se confunda con una actualización.
  const habiaControlador = Boolean(navigator.serviceWorker.controller);

  // El SW nuevo tomó el control (después de `SKIP_WAITING`): recargamos UNA
  // sola vez para que el usuario vea la versión nueva. Sólo si el usuario
  // aceptó, para no recargar por sorpresa cuando la activación la dispara otro
  // cliente o en la primera instalación.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (actualizacionAceptada()) recargarPagina();
  });

  // Registrar CON el build ID en la URL: cada despliegue estrena script y caché.
  // `updateViaCache: 'none'` evita que el navegador sirva sw.js desde su caché
  // HTTP en móviles/PWA instaladas.
  navigator.serviceWorker
    .register(`/sw.js?v=${encodeURIComponent(APP_BUILD_ID)}`, {
      updateViaCache: 'none',
    })
    .then((registration) => {
      // Primera instalación (sin controller previo): registro silencioso. No se
      // escuchan cambios ni se avisa nada; en la próxima carga la página ya
      // estará controlada por el SW y entrará por la rama normal de abajo.
      if (!habiaControlador) return;

      // Cuando el navegador detecta que sw.js cambió (URL `?v=` distinta),
      // instala el nuevo SW y lo deja en `waiting`: ahí se avisa al usuario.
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed') {
            avisarActualizacionDisponible(registration);
          }
        });
      });

      // La página se cargó cuando la actualización ya estaba esperando.
      avisarActualizacionDisponible(registration);

      // Verificación periódica (la PWA instalada en Android no siempre emite
      // 'updatefound'): se usa el método nativo, sin reemplazarlo.
      window.setInterval(async () => {
        try {
          await registration.update();
        } catch {
          // Sin red o servidor caído: se reintenta en el próximo ciclo.
        }
        avisarActualizacionDisponible(registration);
      }, INTERVALO_VERIFICACION_SW);
    })
    .catch((error) => {
      console.warn('❌ Error registrando SW:', error);
    });
}


