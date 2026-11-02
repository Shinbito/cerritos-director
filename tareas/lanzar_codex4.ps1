Set-Location D:\futbol-bot-director
while ((Get-Date) -lt (Get-Date "02-11-2026 04:27") -or (Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'TAREA_GPT_DIRECTOR_2' -and $_.Name -match 'codex' })) { Start-Sleep 60 }
& codex.cmd exec --sandbox workspace-write --skip-git-repo-check -C D:\futbol-bot-director "Lee tareas/TAREA_GPT_DIRECTOR_4.md y cumple la tarea completa. No hagas commits." *> D:\futbol-bot-director\tareas\codex_director_4.log
"$(Get-Date -Format 'dd-MM HH:mm:ss') codex termino (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 D:\futbol-bot-director\tareas\codex_director_4.log
