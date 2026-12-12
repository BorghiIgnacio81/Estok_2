"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from django.utils.safestring import mark_safe
from django.http import FileResponse
from django.views.static import serve
from django.views.generic import RedirectView
from rest_framework_simplejwt.views import (
    TokenRefreshView,
    TokenVerifyView,
)
from inventario.api.viewsets.auth import TokenObtainPairViewConLoginCount
from inventario import views_assetlinks, views_legales

# Personalización del Admin de Django
admin.site.site_header = mark_safe('<span style="color: white; font-weight: bold;">Administración de Estok</span>')
admin.site.site_title = 'Estok'
admin.site.index_title = 'Panel de Administración'

# Ruta al favicon en el sistema de archivos
import os
FAVICON_PATH = os.path.join(settings.BASE_DIR, 'archivador.png')

# Ruta al frontend estático de Astro (index.html en la raíz de staticfiles)
FRONTEND_DIR = settings.STATIC_ROOT

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('inventario.api.urls')),
    # JWT Authentication endpoints
    path('api/token/', TokenObtainPairViewConLoginCount.as_view(), name='token_obtain_pair'),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('api/token/verify/', TokenVerifyView.as_view(), name='token_verify'),
    # MercadoLibre OAuth callback (público, no requiere JWT)
    path('ml-callback/', __import__('inventario.api.viewsets.mercadolibre_views', fromlist=['ml_callback']).ml_callback),
    # Favicon: servir directamente desde Django
    re_path(r'^favicon\.ico$', lambda request: FileResponse(open(FAVICON_PATH, 'rb'), content_type='image/x-icon')),
    re_path(r'^favicon\.png$', lambda request: FileResponse(open(FAVICON_PATH, 'rb'), content_type='image/png')),
    # Páginas legales (públicas, sin autenticación).
    # DEBEN declararse ANTES del catch-all del frontend Astro de abajo: ese
    # patrón sirve index.html para cualquier ruta no reservada, así que si
    # quedaran después nunca llegarían a Django.
    # En producción nginx-combined.conf proxyfica /terminos/ y /privacidad/ a
    # Gunicorn (el resto de las rutas va a Astro).
    path('terminos/', views_legales.terminos, name='terminos'),
    path('privacidad/', views_legales.privacidad, name='privacidad'),
    # Sin barra final: redirige a la versión canónica (con barra).
    path(
        'terminos',
        RedirectView.as_view(pattern_name='terminos', permanent=True),
        name='terminos_sin_barra',
    ),
    path(
        'privacidad',
        RedirectView.as_view(pattern_name='privacidad', permanent=True),
        name='privacidad_sin_barra',
    ),
    # Digital Asset Links de la app Android (TWA) — /.well-known/assetlinks.json
    # Público y sin autenticación: lo consulta el verificador de Android.
    # DEBE declararse ANTES del catch-all del frontend Astro de abajo (igual
    # que las páginas legales): ese patrón sirve index.html para cualquier ruta
    # no reservada, así que si quedara después nunca llegaríamos a esta vista.
    # En producción nginx-combined.conf tiene un exact-match
    # `location = /.well-known/assetlinks.json` que proxyfica a Gunicorn (8001),
    # de modo que es esta vista (y no el archivo estático de Astro) la que
    # responde con el package_name oficial de la TWA: app.eeestok.twa.
    path(
        '.well-known/assetlinks.json',
        views_assetlinks.assetlinks,
        name='assetlinks',
    ),
    # Frontend Astro Static: servir el HTML correcto según la ruta
    # Astro genera HTMLs separados para cada página:
    #   /login  -> login/index.html
    #   /register -> register/index.html
    #   /objetos -> objetos/index.html
    #   / -> index.html
    # Si el archivo no existe, servir index.html (para SPA routing)
    re_path(r'^(?!api/|admin/|static/|media/|assets/|icons/|favicon|manifest\.json|sw\.js)(.+)?$',
        lambda request, path='': serve(
            request,
            f'{path}/index.html' if path else 'index.html',
            document_root=FRONTEND_DIR
        ) if os.path.exists(os.path.join(FRONTEND_DIR, f'{path}/index.html' if path else 'index.html'))
        else serve(request, 'index.html', document_root=FRONTEND_DIR),
        name='frontend_spa'),
]


# Servir archivos multimedia en desarrollo
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
