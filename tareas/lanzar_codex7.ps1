Set-Location D:\futbol-bot-vivo
while (Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'TAREA_GPT_VIVO_3' -and $_.Name -match 'codex' }) { Start-Sleep 60 }
& codex.cmd exec --sandbox workspace-write --skip-git-repo-check -C D:\futbol-bot-vivo "Lee tareas/TAREA_GPT_VIVO_4.md y cumple la tarea completa. No hagas commits." *> D:\futbol-bot-vivo\tareas\codex_vivo_7.log
"$(Get-Date -Format 'dd-MM HH:mm:ss') codex termino (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 D:\futbol-bot-vivo\tareas\codex_vivo_7.log
