// =============================================================================
// BUILD INFO · VERSIÓN + IDENTIFICADOR DE COMPILACIÓN (FUENTE ÚNICA)
// -----------------------------------------------------------------------------
// `VITE_APP_BUILD_ID` lo inyecta el empaquetador (frontend/astro.config.mjs) en
// CADA compilación con el formato `YYMMDD.HHMM[-hashcorto]`:
//
//   Versión 1.1.0 (Build 261204.1530-da8ef2f)
//
// Consumidores:
//   · layout/serviceWorker.ts → registra `/sw.js?v=<build>` (invalida la caché
//     de assets en cada despliegue) y avisa al cartel único de actualización.
//   · layout/redeploy.ts      → aviso «Nueva versión disponible» (singleton)
//     compartido con el Service Worker.
//
// Módulo PURO: sin DOM, sin red, sin estado.
// =============================================================================

/** Versión funcional de la app (espejo de `version.json` / `entrypoint.sh`). */
export const APP_VERSION = '1.1.0';

/**
 * Build ID REAL de este bundle. Vite lo reemplaza en tiempo de compilación por
 * el literal correspondiente; `dev` sólo aparece en un build sin inyección.
 */
export const APP_BUILD_ID: string = String(
  import.meta.env.VITE_APP_BUILD_ID || 'dev',
).trim();

/** Normaliza un identificador para poder interpolarlo sin riesgo en HTML. */
function soloIdentificadores(valor: string): string {
  return String(valor ?? '').replace(/[^0-9A-Za-z._-]/g, '');
}

function dosDigitos(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Etiqueta canónica del banner: `Versión 1.1.0 (Build 261204.1530-da8ef2f)`.
 * Acepta el build y la versión reales del despliegue (los del backend) para que
 * el aviso anuncie la compilación NUEVA, no la que está corriendo en pantalla.
 */
export function etiquetaVersionBuild(
  buildId: string = APP_BUILD_ID,
  version: string = APP_VERSION,
): string {
  return `Versión ${soloIdentificadores(version) || APP_VERSION} (Build ${
    soloIdentificadores(buildId) || APP_BUILD_ID
  })`;
}

/**
 * Sello `YYMMDD.HHMM` a partir de un timestamp ISO (por ejemplo el
 * `deploy_timestamp` de `/api/version/`). Devuelve '' si el valor no es válido.
 */
export function selloDeTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const fecha = new Date(String(iso));
  if (Number.isNaN(fecha.getTime())) return '';
  return (
    String(fecha.getFullYear()).slice(-2) +
    dosDigitos(fecha.getMonth() + 1) +
    dosDigitos(fecha.getDate()) +
    '.' +
    dosDigitos(fecha.getHours()) +
    dosDigitos(fecha.getMinutes())
  );
}

/**
 * Build ID embebido en la URL de registro del Service Worker
 * (`/sw.js?v=<build>`): es el build del despliegue NUEVO, el que quedó en
 * estado `waiting` y todavía no tomó el control de la página.
 */
export function buildIdDeServiceWorker(
  scriptURL: string | null | undefined,
): string | null {
  if (!scriptURL) return null;
  try {
    const build = new URL(String(scriptURL)).searchParams.get('v');
    return build ? soloIdentificadores(build) || null : null;
  } catch {
    return null;
  }
}
