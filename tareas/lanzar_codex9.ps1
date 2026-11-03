Set-Location D:\futbol-bot-director
while (Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'TAREA_GPT_DIRECTOR_8' -and $_.Name -match 'codex' }) { Start-Sleep 60 }
& codex.cmd exec --sandbox workspace-write --skip-git-repo-check -C D:\futbol-bot-director "Lee tareas/TAREA_GPT_DIRECTOR_9.md y cumple la tarea completa. No hagas commits." *> D:\futbol-bot-director\tareas\codex_director_9.log
"$(Get-Date -Format 'dd-MM HH:mm:ss') codex termino (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 D:\futbol-bot-director\tareas\codex_director_9.log
