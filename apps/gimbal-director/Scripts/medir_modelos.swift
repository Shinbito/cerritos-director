import CoreImage
import CoreML
import Foundation

/// Velocidad de los detectores del autónomo en ESTE Mac (ms por cuadro con el mismo camino de la app:
/// DetectorRFDETR.detectar = estirar a 448 + CoreML + postproceso). La corre Scripts/medir_modelos.sh, que antes deja
/// los modelos compilados donde DetectorRFDETR los busca (~/Library/Application Support/Modelos).
/// Uso: medir_modelos [--imagen foto.jpg] [--cuadros 60]
@main struct MedirModelos {
    static func main() {
        let args = CommandLine.arguments
        func valor(_ nombre: String) -> String? {
            guard let i = args.firstIndex(of: nombre), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        let cuadros = max(10, Int(valor("--cuadros") ?? "") ?? 60)
        let imagen: CIImage
        if let ruta = valor("--imagen"), let foto = CIImage(contentsOf: URL(fileURLWithPath: ruta)) {
            imagen = foto
            print("Imagen: \(ruta) (\(Int(foto.extent.width))x\(Int(foto.extent.height)))")
        } else {
            // Sin foto: ruido 1280x720 (el tiempo de CoreML casi no depende del contenido).
            let ruido = CIFilter(name: "CIRandomGenerator")?.outputImage ?? CIImage(color: .gray)
            imagen = ruido.cropped(to: CGRect(x: 0, y: 0, width: 1280, height: 720))
            print("Imagen: ruido 1280x720 (usa --imagen cuadro.jpg para una foto real de la cancha)")
        }
        print("Modelo     carga_ms  primera_ms  p50_ms  p90_ms  max_ms  cuadros/s  detecciones  ¿≥10 Hz?")
        for modelo in VivoModelo.allCases {
            let nombre = modelo == .nano ? "Nano 2.0" : "Medium"
            let t0 = ProcessInfo.processInfo.systemUptime
            let detector: DetectorRFDETR
            do { detector = try DetectorRFDETR(modelo: modelo) } catch {
                print("\(nombre.padding(toLength: 10, withPad: " ", startingAt: 0)) sin modelo: \(error.localizedDescription)")
                continue
            }
            let carga = (ProcessInfo.processInfo.systemUptime - t0) * 1000
            var tiempos: [Double] = []
            var primera = 0.0, encontradas = 0
            for i in 0..<(cuadros + 1) {
                let a = ProcessInfo.processInfo.systemUptime
                let cajas = (try? detector.detectar(imagen, umbral: 0.25)) ?? []
                let ms = (ProcessInfo.processInfo.systemUptime - a) * 1000
                if i == 0 { primera = ms } else { tiempos.append(ms) }
                encontradas = cajas.count
            }
            tiempos.sort()
            let p50 = tiempos[tiempos.count / 2], p90 = tiempos[Int(Double(tiempos.count) * 0.9)], maximo = tiempos.last ?? 0
            let hz = 1000 / p50
            let linea = String(format: "%@ %8.0f  %10.0f  %6.1f  %6.1f  %6.1f  %9.1f  %11ld  %@",
                               nombre.padding(toLength: 10, withPad: " ", startingAt: 0), carga, primera, p50, p90, maximo, hz,
                               encontradas, hz >= 10 ? "sí" : "NO")
            print(linea)
        }
        print("El autónomo pide entre 5 y 15 cuadros analizados por segundo (12 por defecto); el gimbal necesita unos 10.")
    }
}
