# Para Claude del VPS (pedido del usuario, 31-10-2026) — mandar apenas se reconecte

1. Incrustar la app de analisis (de GPT, carpeta app/ rama app) en Cerritos Pro del sitio de PRUEBA como una
   **pestana nueva visible SOLO para admins** (tabla administradores). Usuarios normales no la ven ni pueden usar
   la API publica de partidos (responder 403 a no-admins en /api/partidos*).
2. Crear un **nuevo tipo de usuario "premium"** en Supabase (ej. columna/rol `premium` con fecha de vencimiento
   opcional, y como lo asigna un admin). Por ahora premium NO entra a la pestana (solo admins), salvo que el usuario
   diga otra cosa: dejarlo preparado para habilitarlo despues con un solo cambio (ej. "admins o premium").
3. Lado servidor de las mejoras de seguridad de la app (ver app/DESPLIEGUE.md cuando GPT lo termine):
   - reporte.html servido desde otro origen o con `Content-Security-Policy: sandbox` (tiene scripts y nombres
     escritos por usuarios; no debe correr en el mismo origen que la sesion de Supabase);
   - CORS sin comodin si la app manda credenciales; permitir img.youtube.com en la CSP de la pagina;
   - limite de 5 partidos en espera validado en el servidor (ya existe: confirmar);
   - mensajes de error al usuario sin rutas de archivos.
4. Seguir con el resumen tipo futbol profesional en resultados.html y partido-detalle.html (prueba).
Produccion: nada hasta que el usuario apruebe.
