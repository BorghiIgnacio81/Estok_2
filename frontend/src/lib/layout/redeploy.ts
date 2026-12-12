// =============================================================================
// REDEPLOY BANNER - Detecta un nuevo deploy y ofrece recargar
// Extraído de layouts/BaseLayout.astro (Fase A · refactor preventivo).
//
// El aviso NO dibuja su propio cartel: delega en `actualizacionDisponible.ts`
// (singleton), el mismo que usa el Service Worker. Así un redeploy muestra UN
// ÚNICO cartel (antes convivían el azul de acá y los verdes del SW, apilados).
//
// El texto anuncia el NÚMERO REAL DE COMPILACIÓN del despliegue nuevo:
//   «Versión 1.1.0 (Build 261204.1530-da8ef2f)»
// El build sale del `deploy_timestamp` que publica `/api/version/` (formateado
// YYMMDD.HHMM); si el backend no lo expone, se usa el build inyectado por Vite.
// =============================================================================
import { getToken } from '../../services/auth';
import { APP_BUILD_ID, selloDeTimestamp } from './buildInfo';
import { mostrarBannerActualizacion } from './actualizacionDisponible';

const token = getToken();


  // ===========================================================================
  // REDEPLOY BANNER - Detectar si hay un nuevo deploy
  // ===========================================================================

  let redeployCheckInterval: number | null = null;
  let lastKnownVersion: string | null = localStorage.getItem('estok_version');

  async function checkForNewDeploy() {
    try {
      const { fetchVersion } = await import('../../services/auth');
      // forceRefresh=true para evitar caché HTTP y detectar cambios reales
      const versionInfo = await fetchVersion(true);
      // Usar deploy_timestamp (siempre cambia) + version como identificador único de deploy
      const currentVersion = versionInfo.deploy_timestamp || versionInfo.version || versionInfo.commit;

      if (!lastKnownVersion) {
        // Primera vez: guardar versión actual
        lastKnownVersion = currentVersion;
        localStorage.setItem('estok_version', currentVersion);
        return;
      }

      // Si la versión cambió, mostrar banner de redeploy
      if (currentVersion !== lastKnownVersion) {
        mostrarBannerRedeploy(versionInfo);
        lastKnownVersion = currentVersion;
        localStorage.setItem('estok_version', currentVersion);
      }
    } catch {
      // Silencioso
    }
  }

  function mostrarBannerRedeploy(versionInfo: { version: string; commit: string; deploy_timestamp: string | null }) {
    // BUILD del despliegue nuevo: sello YYMMDD.HHMM del timestamp del backend
    // (o el hash corto del commit si el sello no se puede formatear).
    const build =
      selloDeTimestamp(versionInfo.deploy_timestamp) ||
      String(versionInfo.commit || '').slice(0, 7) ||
      APP_BUILD_ID;

    // MISMO cartel que usa el Service Worker (singleton): si el SW ya avisó de
    // esta actualización, no se apila un segundo aviso azul encima del verde.
    mostrarBannerActualizacion({ build, version: versionInfo.version });
  }

  export function startRedeployCheck() {
    if (redeployCheckInterval) return;
    // Checkear cada 30 segundos para detectar cambios rápido
    checkForNewDeploy();
    redeployCheckInterval = window.setInterval(checkForNewDeploy, 30000);
  }

  export function stopRedeployCheck() {
    if (redeployCheckInterval) {
      clearInterval(redeployCheckInterval);
      redeployCheckInterval = null;
    }
  }

  if (token) {
    startRedeployCheck();
  }
