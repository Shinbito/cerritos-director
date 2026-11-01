// Cerritos.exe: abre la ventana unica de Cerritos (gimbal + director + grabacion, Dia/Noche) sin consola.
// Corre "node cerritos.mjs --abrir" (misma carpeta, o D:\futbol-bot\apps\lanzador) y termina cuando se cierra la ventana.
// Compilar: csc /target:winexe /out:Cerritos.exe Cerritos.cs
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

class Cerritos
{
    [STAThread]
    static int Main()
    {
        string carpeta = Path.GetDirectoryName(Process.GetCurrentProcess().MainModule.FileName);
        string script = Path.Combine(carpeta, "cerritos.mjs");
        if (!File.Exists(script)) script = @"D:\futbol-bot\apps\lanzador\cerritos.mjs";
        try
        {
            var p = Process.Start(new ProcessStartInfo("node", "\"" + script + "\" --abrir")
            {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(script)
            });
            p.WaitForExit();
            return p.ExitCode;
        }
        catch (Exception e)
        {
            MessageBox.Show("No se pudo abrir Cerritos: " + e.Message + "\n\n¿Está instalado Node.js?", "Cerritos");
            return 1;
        }
    }
}
