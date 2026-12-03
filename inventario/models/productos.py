"""
Productos: Objeto (entidad única) y HistorialPrecio.

Taxonomía unificada: Objeto es la ÚNICA entidad de inventario.
La clasificación se hace exclusivamente a través de la FK `categoria`
(hacia Categoria, cuyas instancias oficiales son las 11 de Mercado Libre).

Los campos que antes vivían en las subclases multi-tabla (LibroRevista,
Tecnologia, MuebleArte, Ropa) ahora son campos opcionales del propio Objeto.
No se pierde capacidad de almacenamiento.
"""
from .base import (
    models,
    uuid,
    timezone,
)
from .objeto_metodos import ObjetoMetodosMixin
from .historial_precio import HistorialPrecio  # noqa: F401

class Objeto(ObjetoMetodosMixin, models.Model):
    """
    Única entidad de inventario.
    Clasificado exclusivamente por la FK `categoria`.
    Incluye soft delete (deleted_at) para evitar pérdida de información.
    Pertenece a un Estok.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    nombre = models.CharField(max_length=300, verbose_name="Nombre del objeto")
    descripcion = models.TextField(blank=True, verbose_name="Descripción")

    # Estok al que pertenece
    estok = models.ForeignKey(
        'inventario.Estok',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='objetos',
        verbose_name="Estok"
    )

    # Organización espacial
    ubicacion = models.ForeignKey(
        'inventario.Ubicacion',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos',
        verbose_name="Ubicación"
    )
    contenedor = models.ForeignKey(
        'inventario.Contenedor',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos',
        verbose_name="Contenedor"
    )
    parent_grid_row = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="Fila del casillero en el contenedor",
        help_text="Coordenada relativa (fila, 1-based) del casillero de la grilla del contenedor donde reside este objeto."
    )
    parent_grid_col = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="Columna del casillero en el contenedor",
        help_text="Coordenada relativa (columna, 1-based) del casillero de la grilla del contenedor donde reside este objeto."
    )

    # Clasificación: ÚNICA vía Categoria (taxonomía unificada, sin "Tipo")
    categoria = models.ForeignKey(
        'inventario.Categoria',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos',
        verbose_name="Categoría"
    )

    # Relación de contención entre objetos (objeto_padre = contenedor lógico)
    es_contenedor = models.BooleanField(
        default=False,
        verbose_name="Es contenedor",
        help_text="Si está marcado, este objeto puede contener otros objetos dentro"
    )
    # =====================================================================
    # CAJA LLENA / LOTE DE OBJETOS EN FOTO
    # ---------------------------------------------------------------------
    # Espejo de `Contenedor.esta_llena` para los OBJETOS declarados como caja
    # (`es_contenedor=True`): el operador fotografía una caja con decenas de
    # piezas y NO las desglosa una por una. Declara la caja LLENA y,
    # opcionalmente, la cantidad estimada del lote (ej. 40 revistas). El
    # backend NO crea Objetos: el stock sigue siendo el bulto físico y el
    # listado lo etiqueta como «Lote» (ver frontend/src/lib/cajaEstadoBadge.ts).
    # =====================================================================
    esta_llena = models.BooleanField(
        default=False,
        verbose_name="Caja llena (lote en foto)",
        help_text="Marca el objeto declarado como caja/contenedor como LLENO: su contenido está fotografiado como lote y no admite más objetos. El listado lo etiqueta como «Caja llena» / «Lote foto» en vez de «Contenedor vacío»."
    )
    cantidad_objetos_lote = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="Cantidad estimada de objetos en el lote",
        help_text="Cantidad aproximada de piezas que contiene el lote fotografiado (ej. 40 para una colección de 40 revistas). Opcional: sólo se muestra cuando la caja está marcada como llena."
    )
    # =====================================================================
    # ETIQUETAS QR IMPRIMIBLES (espejo de `Contenedor.qr_impreso`)
    # ---------------------------------------------------------------------
    # El modal «🖨️ Imprimir QRs» lista y rotula TAMBIÉN las cajas registradas
    # como Objeto (`es_contenedor=True` / `esta_llena=True`). Sin esta marca,
    # esas etiquetas se verían SIEMPRE como «Nuevas» y el filtro «nuevas» no
    # podría dejar de incluirlas después de imprimirlas.
    # =====================================================================
    qr_impreso = models.BooleanField(
        default=False,
        verbose_name="QR impreso",
        help_text=(
            "True cuando la etiqueta QR de esta caja-Objeto ya se generó e "
            "imprimió desde «Imprimir QRs» (PDF A4). Alimenta el badge "
            "«Impreso» y el filtro «nuevas» del modal de etiquetas."
        )
    )
    objeto_padre = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos_contenidos',
        verbose_name="Objeto contenedor padre",
        help_text="Si este objeto está dentro de otro objeto que actúa como contenedor"
    )
    # =====================================================================
    # «EN TRÁNSITO INTERNO» (evento onDrop dentro de un mueble anfitrión)
    # El objeto ya reside físicamente dentro del mueble con sub-divisiones
    # internas, pero todavía NO fue ubicado de forma fina en un estante
    # definitivo. Se limpia al asignarle un estante/casillero concreto.
    # =====================================================================
    en_transito_interno = models.BooleanField(
        default=False,
        verbose_name="En tránsito interno",
        help_text="Activo cuando el objeto fue soltado dentro de un mueble con sub-divisiones internas SIN indicar un estante/casillero concreto."
    )

    # Estado y valoración
    estado_conservacion = models.CharField(
        max_length=50,
        choices=[
            ('excelente', 'Excelente'),
            ('bueno', 'Bueno'),
            ('regular', 'Regular'),
            ('malo', 'Malo'),
            ('muy_malo', 'Muy malo'),
        ],
        default='bueno',
        verbose_name="Estado de conservación"
    )
    valor_estimado = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Valor estimado"
    )
    color = models.CharField(max_length=100, blank=True, verbose_name="Color")

    # =====================================================================
    # CAMPOS ESPECÍFICOS (antes en subclases multi-tabla)
    # Ahora son opcionales en Objeto. Nulos/blank = no aplican al objeto.
    # =====================================================================
    # Libro / Revista / Cómic
    autor = models.CharField(max_length=300, blank=True, verbose_name="Autor")
    edicion = models.CharField(max_length=100, blank=True, verbose_name="Edición")
    anio = models.IntegerField(null=True, blank=True, verbose_name="Año de publicación")
    isbn_issn = models.CharField(
        max_length=30,
        blank=True,
        verbose_name="ISBN / ISSN",
        help_text="Código ISBN para libros o ISSN para revistas"
    )
    nombre_serie = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Nombre de la serie",
        help_text="Ej: Garfield, Batman, Los Simpsons"
    )
    titulo_tomo = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Título del tomo",
        help_text="Ej: Se queda con la torta, El caballero oscuro"
    )
    numero_tomo = models.IntegerField(
        null=True,
        blank=True,
        verbose_name="Número del tomo",
        help_text="Ej: 2, 15, 100"
    )
    editorial = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Editorial",
        help_text="Ej: Planeta DeAgostini, DC Comics, Marvel"
    )
    idioma = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Idioma",
        help_text="Ej: Español, Inglés, Portugués"
    )

    # Tecnología / Electrónica
    marca = models.CharField(max_length=200, blank=True, verbose_name="Marca")
    modelo = models.CharField(max_length=200, blank=True, verbose_name="Modelo")
    numero_serie = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Número de serie",
        help_text="Número de serie único del dispositivo"
    )
    peso = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Peso (kg)"
    )
    especificaciones = models.JSONField(
        blank=True,
        default=dict,
        verbose_name="Especificaciones técnicas (JSON)",
        help_text="Almacena especificaciones flexibles en formato JSON (RAM, almacenamiento, etc.)"
    )

    # Mueble / Obra de arte / Antigüedad
    material = models.CharField(max_length=200, blank=True, verbose_name="Material")
    largo = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Largo (cm)"
    )
    ancho = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Ancho (cm)"
    )
    alto = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Alto (cm)"
    )
    artista_fabricante = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Artista / Fabricante"
    )

    # Ropa / Accesorio
    tamano = models.CharField(
        max_length=50,
        blank=True,
        verbose_name="Tamaño / Talla",
        help_text="Ej: S, M, L, XL, 38, 42, etc."
    )

    # =====================================================================
    # Trazabilidad y legado
    # =====================================================================
    # Dueño original EXTERNO (no usuario de la plataforma): se guarda como
    # metadata plana (texto) porque no existe una cuenta que lo represente.
    # Si tiene valor y `beneficiario` queda vacío, el backend abre
    # automáticamente una VOTACIÓN PENDIENTE en el módulo de Decisiones
    # (ver services/decisiones_service.py).
    dueno_externo_nombre = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Dueño original externo (sin cuenta)",
        help_text=(
            "Nombre plano de un dueño que NO es usuario de la plataforma. "
            "Convive con la FK dueno_original: alcanza uno de los dos para "
            "que el objeto tenga dueño."
        )
    )
    dueno_original = models.ForeignKey(
        'inventario.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos_dueno',
        verbose_name="Dueño original"
    )
    beneficiario = models.ForeignKey(
        'inventario.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos_beneficiario',
        verbose_name="Beneficiario"
    )

    # Estado de completitud (para IA con campos pendientes)
    ESTADO_CARGA_CHOICES = [
        ('completo', 'Completo'),
        ('incompleto', 'Incompleto - requiere datos del usuario'),
        ('pendiente_ia', 'Pendiente de análisis por IA'),
    ]
    estado_carga = models.CharField(
        max_length=20,
        choices=ESTADO_CARGA_CHOICES,
        default='pendiente_ia',
        verbose_name="Estado de carga",
        help_text="Indica si el objeto tiene todos los datos o falta información del usuario"
    )
    campos_pendientes = models.JSONField(
        blank=True,
        default=list,
        verbose_name="Campos pendientes",
        help_text="Lista de campos que la IA no pudo determinar y requiere input del usuario"
    )

    # Acción del dueño original (Conservar / Vender / Tirar / Donar / Mudar)
    # 'mudar' = el dueño RECLAMA el objeto antes de que venza el período de
    # gracia del descarte para trasladarlo a otro Estok (Mudanza Inter-Estok).
    OWNER_ACTION_CHOICES = [
        ('vender', 'Vender'),
        ('conservar', 'Conservar'),
        ('tirar', 'Tirar / Desechar'),
        ('donar', 'Donar'),
        ('mudar', 'Mudar / Reclamar para mudanza'),
    ]
    owner_action = models.CharField(
        max_length=20,
        choices=OWNER_ACTION_CHOICES,
        null=True,
        blank=True,
        verbose_name="Acción del dueño original",
        help_text=(
            "Decisión del dueño original sobre qué hacer con el objeto: "
            "Conservar, Vender, Tirar o Donar"
        )
    )

    # ------------------------------------------------------------------
    # DONACIÓN (decisión 'donar'): destino y despacho
    # ------------------------------------------------------------------
    # El modal de donación (components/objetos/ModalDonacion.tsx) permite dos
    # destinos: un USUARIO REGISTRADO del Estok (se transfiere la propiedad y
    # el objeto pasa a ser su beneficiario) o un TERCERO/EXTERNE (texto plano).
    # La lógica vive en services/donacion_service.py (fuente única).
    MODO_ENVIO_DONACION_CHOICES = [
        ('en_mano', 'En mano'),
        ('paqueteria', 'Paquetería privada'),
    ]
    usuario_donacion = models.ForeignKey(
        'inventario.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos_donados_recibidos',
        verbose_name="Usuario registrado que recibe la donación",
        help_text="Destino de la donación cuando se elige «Usuario registrado»."
    )
    destinatario_donacion = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Destinatario / entidad de la donación",
        help_text="Nombre de la persona o entidad que recibe el objeto donado."
    )
    direccion_donacion = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Dirección de entrega de la donación"
    )
    email_donacion = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Email de contacto de la donación"
    )
    modo_envio = models.CharField(
        max_length=20,
        choices=MODO_ENVIO_DONACION_CHOICES,
        blank=True,
        verbose_name="Modo de envío de la donación",
        help_text="En mano o paquetería privada (solo para destinatarios externos)."
    )
    donado_en = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Donación registrada",
        help_text="Momento en que el dueño marcó la decisión de donar el objeto."
    )

    # ------------------------------------------------------------------
    # DESCARTE CON PERÍODO DE GRACIA (Bloque 4 de la pestaña Decisiones)
    # ------------------------------------------------------------------
    # Cuando se ordena tirar un objeto y en el Estok hay MÁS DE UN usuario
    # activo, el descarte NO es inmediato: se abre un período de gracia en el
    # que cualquier miembro puede reclamar el objeto (Conservar / Mudar). La
    # fecha límite exacta se persiste acá y alimenta el contador regresivo del
    # Alerta Rojo del frontend. Ver inventario/services/descarte_service.py.
    descartado_en = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Orden de descarte emitida",
        help_text="Momento exacto en que se ordenó tirar el objeto (inicio del período de gracia)."
    )
    fecha_limite_descarte = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Fin del período de gracia",
        help_text=(
            "Fecha y hora EXACTA en que vence el período de gracia del descarte. "
            "Mientras no venza, el objeto sigue visible y puede ser reclamado."
        )
    )

    # ------------------------------------------------------------------
    # DESPACHO FÍSICO DE ENVÍOS VENDIDOS (solo Administrador Físico)
    # ------------------------------------------------------------------
    despachado_en = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Envío despachado",
        help_text="Momento en que el Administrador Físico despachó el envío del objeto vendido."
    )
    despachado_por = models.ForeignKey(
        'inventario.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetos_despachados',
        verbose_name="Despachado por"
    )

    # Publicación en marketplaces
    plataformas_publicadas = models.JSONField(
        blank=True,
        default=list,
        verbose_name="Plataformas publicadas",
        help_text="Lista de plataformas donde se ha publicado (ej: ['facebook', 'instagram', 'mercadolibre'])"
    )

    # Auditoría
    fecha_registro = models.DateTimeField(auto_now_add=True, verbose_name="Fecha de registro")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Última actualización")

    # Soft Delete
    deleted_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Fecha de eliminación (soft delete)"
    )

    class Meta:
        verbose_name = "Objeto"
        verbose_name_plural = "Objetos"
        ordering = ['-fecha_registro']
