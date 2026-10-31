# Para agentes (GPT/Codex, Claude u otros)

Leer primero `CLAUDE.md` (proyecto madre: subproyectos y reglas) e `INTEGRACION.md` (como se conecta la app de
subida de videos y la pagina de Liga Cerritos con este bot).

Reglas cortas:
- Una sola GPU en este PC: no lanzar nada que use GPU sin coordinar (lo maneja Claude local).
- Cada agente en su carpeta y en su rama de git; no modificar `pipeline/` sin coordinar (es del analisis).
- La app (GPT) va en su propia carpeta o repo y habla con el bot solo por lo definido en `INTEGRACION.md`.
- Espanol simple en comentarios y textos.
