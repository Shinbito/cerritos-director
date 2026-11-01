// "Cerritos Gimbal.exe" / "Cerritos Director.exe": abre iniciar.ps1 en el modo que dice el nombre del .exe.
// Si el nombre dice "Noche" usa el modelo v2 (mejor de noche); si no, el v3 (mejor de dia).
// Compilar: csc /target:exe /out:"Cerritos Gimbal.exe" Lanzador.cs   (csc viene con Windows: .NET Framework 4)
using System;
using System.Diagnostics;
using System.IO;

class Lanzador
{
    static int Main()
    {
        string exe = Process.GetCurrentProcess().MainModule.FileName;
        string modo = Path.GetFileNameWithoutExtension(exe).ToLower().Contains("director") ? "director" : "gimbal";
        string modelo = Path.GetFileNameWithoutExtension(exe).ToLower().Contains("noche") ? "v2" : "v3";
        string script = Path.Combine(Path.GetDirectoryName(exe), "iniciar.ps1");
        if (!File.Exists(script)) script = @"D:\futbol-bot\apps\lanzador\iniciar.ps1";
        var p = Process.Start(new ProcessStartInfo("powershell.exe",
            "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" -Modo " + modo + " -Modelo " + modelo) { UseShellExecute = false });
        p.WaitForExit();
        return p.ExitCode;
    }
}
