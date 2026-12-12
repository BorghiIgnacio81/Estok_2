"""Páginas legales públicas servidas por Django.

Google Play Console / AdMob exigen URLs públicas para los Términos y la
Política de Privacidad. El frontend Astro publica /terminos-servicio y
/politica-privacidad; estas rutas (/terminos/ y /privacidad/) las sirve
Django para poder enlazarlas desde la app sin depender del build de Astro
(nginx-combined.conf las proxyfica a Gunicorn).

Ambas vistas son PÚBLICAS (sin JWT ni sesión) y comparten los mismos datos de
contacto y fecha, así no se duplican en cada plantilla.
"""

from datetime import date

from django.shortcuts import render

# Fuente única de los datos comunes a los dos documentos.
CONTACTO = 'appestok@gmail.com'
ACTUALIZADO = date(2026, 11, 5)


def _contexto(seccion: str, titulo: str, descripcion: str) -> dict:
    """Contexto común de las dos páginas legales."""
    return {
        'seccion': seccion,
        'titulo': titulo,
        'descripcion': descripcion,
        'contacto': CONTACTO,
        'actualizado': ACTUALIZADO,
    }


def terminos(request):
    """Términos del Servicio (/terminos/)."""
    return render(
        request,
        'legal/terminos.html',
        _contexto(
            'terminos',
            'Términos del Servicio',
            'Condiciones de uso de Estok, planes, pagos, publicaciones en Mercado Libre y responsabilidades.',
        ),
    )


def privacidad(request):
    """Política de Privacidad (/privacidad/)."""
    return render(
        request,
        'legal/privacidad.html',
        _contexto(
            'privacidad',
            'Política de Privacidad',
            'Cómo Estok recopila, usa y protege tus datos personales y los de tu inventario.',
        ),
    )
