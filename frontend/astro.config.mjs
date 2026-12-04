// =============================================================================
// Astro Configuration - Estok Frontend
// Server mode: rutas dinámicas con [id] se renderizan en servidor
// Rutas estáticas se renderizan en build
//
// EMPAQUETADO MÓVIL (TWA / PWABuilder / Capacitor):
//   El despliegue real es SSR (Django API + Astro Node detrás de Nginx), por lo
//   que el paquete Android debe apuntar a https://eeestok.duckdns.org (TWA) o a
//   `server.url` en Capacitor. NO se requiere `output: 'static'`. Ver
//   PWA_MOVIL_EMPAQUETADO.md.
// =============================================================================

import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import node from '@astrojs/node';
import { execSync } from 'node:child_process';

// =============================================================================
// BUILD ID DINÁMICO → VITE_APP_BUILD_ID
// -----------------------------------------------------------------------------
// Se calcula UNA sola vez por compilación y se inyecta en TODO el bundle
// (cliente y SSR) con `vite.define`. Formato: `YYMMDD.HHMM` (fecha/hora local
// del build) + hash corto del commit de Git cuando el repo está disponible:
//
//   VITE_APP_BUILD_ID = "261204.1530-da8ef2f"
//
// Prioridad: 1) variable de entorno ya provista (CI / Coolify)
//            2) sello temporal + git rev-parse --short HEAD
//            3) sello temporal puro (en la imagen Docker no hay .git)
//
// Lo consumen:
//   · src/lib/layout/buildInfo.ts   → etiqueta «Versión 1.1.0 (Build …)»
//   · src/lib/layout/redeploy.ts    → banner «Nueva versión desplegada»
//   · src/lib/layout/serviceWorker.ts → registra `/sw.js?v=<build>` para que el
//     Service Worker invalide la caché de assets en CADA despliegue.
// =============================================================================
function dosDigitos(n) {
  return String(n).padStart(2, '0');
}

/** Sello `YYMMDD.HHMM` (hora local) de una fecha. */
function selloDeBuild(fecha) {
  return (
    String(fecha.getFullYear()).slice(-2) +
    dosDigitos(fecha.getMonth() + 1) +
    dosDigitos(fecha.getDate()) +
    '.' +
    dosDigitos(fecha.getHours()) +
    dosDigitos(fecha.getMinutes())
  );
}

/** Hash corto del commit actual ('' si no hay repo/.git disponible). */
function hashCortoCommit() {
  try {
    return execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

const BUILD_ID =
  process.env.VITE_APP_BUILD_ID ||
  [selloDeBuild(new Date()), hashCortoCommit()].filter(Boolean).join('-');
process.env.VITE_APP_BUILD_ID = BUILD_ID;

// https://astro.build/config
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || 'https://eeestok.duckdns.org',
  output: 'server',
  adapter: node({
    mode: 'standalone',
  }),
  compressHTML: true,
  build: {
    assets: 'assets',
    inlineStylesheets: 'auto',
  },
  // Pruebas en un móvil real dentro de la misma red: `npm run dev` escucha en
  // la IP de la PC. OJO: getUserMedia exige HTTPS salvo en localhost, así que
  // para probar la CÁMARA usá la URL de producción o un túnel HTTPS.
  server: {
    host: true,
    port: 4321,
  },
  preview: {
    host: true,
    port: 4321,
  },
  vite: {
    plugins: [tailwindcss()],
    // BUILD ID: se reemplaza en tiempo de compilación en cliente Y en SSR, así
    // el banner PWA y el registro del Service Worker muestran siempre el número
    // real de compilación del despliegue vigente.
    define: {
      'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(BUILD_ID),
    },
    build: {
      // WebView de Android (TWA/Capacitor) y Safari iOS 14+: evita sintaxis que
      // los WebView viejos no soportan (rompe los <script> de la app).
      target: ['es2020', 'safari14', 'chrome87'],
      cssMinify: true,
      minify: 'esbuild',
    },
  },
});

