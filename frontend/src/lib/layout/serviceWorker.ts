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
// El aviso visual NO se dibuja acá: lo centraliza `actualizacionDisponible.ts`
// (singleton), compartido con `redeploy.ts`, para que un redeploy muestre UN
// ÚNICO cartel y no varios apilados.
// =============================================================================

import { APP_BUILD_ID, buildIdDeServiceWorker } from './buildInfo';
import {
  actualizacionAceptada,
  mostrarBannerActualizacion,
  recargarPagina,
} from './actualizacionDisponible';

/** Cada cuánto se fuerza la comprobación de un SW nuevo (ms). */
const INTERVALO_VERIFICACION_SW = 60_000;

/**
 * Si el Service Worker nuevo quedó en `waiting`, avisa al cartel ÚNICO.
 * Lo llaman los tres puntos de detección (updatefound, carga inicial y chequeo
 * periódico); el singleton se encarga de que se muestre una sola vez.
 */
function avisarActualizacionDisponible(registro: ServiceWorkerRegistration): void {
  if (!registro.waiting || !navigator.serviceWorker.controller) return;
  const buildNuevo =
    buildIdDeServiceWorker(registro.waiting.scriptURL) ??
    buildIdDeServiceWorker(registro.active?.scriptURL) ??
    APP_BUILD_ID;
  mostrarBannerActualizacion({
    build: buildNuevo,
    // El botón «Actualizar ahora» pide al SW nuevo que tome el control; la
    // recarga la coordina el singleton (controllerchange + respaldo).
    aplicar: () => registro.waiting?.postMessage({ type: 'SKIP_WAITING' }),
  });
}


// =============================================================================
// REGISTRO DEL SW + TRES PUNTOS DE DETECCIÓN DE UN SW NUEVO
// =============================================================================

if ('serviceWorker' in navigator) {
  // El SW nuevo tomó el control (después de `SKIP_WAITING`): recargamos para
  // que el usuario vea la versión nueva. Sólo si el usuario aceptó, para no
  // recargar por sorpresa cuando la activación la dispara otro cliente.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (actualizacionAceptada()) recargarPagina();
  });

  // Registrar CON el build ID en la URL: cada despliegue estrena script y caché.
  navigator.serviceWorker
    .register(`/sw.js?v=${encodeURIComponent(APP_BUILD_ID)}`)
    .then((registration) => {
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


