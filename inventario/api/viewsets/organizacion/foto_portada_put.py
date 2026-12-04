"""
ALIAS DE LA FOTO DE PORTADA en el PUT / PATCH del contenedor / mueble.

El campo canónico del modelo es `Contenedor.foto`, y es el que manda el frontend
(`PUT /api/contenedores/<id>/` multipart con la clave `foto`). Para que la API
sea tolerante con clientes externos (y con las rutas mencionadas históricamente
como `/api/cajas/` o `/api/almacenamiento/`), se aceptan los alias
`foto_portada` e `imagen`: el archivo se copia a `foto` antes de serializar, sin
duplicar el campo ni tocar el resto del payload.

La normalización vive acá (y no en el viewset) para respetar la modularidad de
`organizacion/` y mantener `contenedores.py` por debajo del límite de tamaño.
"""

from typing import Any

# Alias aceptados, en orden de prioridad (el primero gana si vienen varios).
ALIAS_FOTO_PORTADA = ('foto_portada', 'imagen')


def datos_con_foto_portada(data: Any) -> Any:
    """
    Devuelve una copia MUTABLE de `data` con el alias de la foto copiado a
    `foto`. Si el payload ya trae `foto` (caso normal del frontend), o no es
    copiable (datos no-dict), se devuelve el original sin tocar.

    Los archivos viajan dentro del mismo QueryDict del multipart, por eso se
    copia con `getlist`/`setlist`: así el `UploadedFile` se conserva íntegro y
    DRF lo recibe como si hubiera llegado con el nombre canónico.
    """
    if 'foto' in data or not hasattr(data, 'copy'):
        return data

    for alias in ALIAS_FOTO_PORTADA:
        if alias not in data:
            continue
        copia = data.copy()
        if hasattr(copia, 'setlist') and hasattr(copia, 'getlist'):
            copia.setlist('foto', copia.getlist(alias))
        else:  # dict plano (JSON)
            copia['foto'] = copia[alias]
        del copia[alias]
        return copia

    return data
