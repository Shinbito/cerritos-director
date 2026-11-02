Set-Location D:\futbol-bot-director
& codex.cmd exec --sandbox workspace-write --skip-git-repo-check -C D:\futbol-bot-director "Lee tareas/TAREA_GPT_DIRECTOR_5.md y cumple la tarea completa. No hagas commits." *> D:\futbol-bot-director\tareas\codex_director_5.log
"$(Get-Date -Format 'dd-MM HH:mm:ss') codex termino (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 D:\futbol-bot-director\tareas\codex_director_5.log
