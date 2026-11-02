Start-Sleep 180
Set-Location D:\futbol-bot-vivo
& codex.cmd exec --sandbox workspace-write --skip-git-repo-check -C D:\futbol-bot-vivo "Lee tareas/TAREA_GPT_VIVO_3.md y cumple la tarea completa. No hagas commits." *> D:\futbol-bot-vivo\tareas\codex_vivo_6.log
"$(Get-Date -Format 'dd-MM HH:mm:ss') codex termino (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 D:\futbol-bot-vivo\tareas\codex_vivo_6.log
