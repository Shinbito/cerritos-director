// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/VivoPostproceso.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import Foundation

/// Postproceso de RF-DETR: cajas cxcywh normalizadas + logits por clase → sigmoid, umbral y top-k.
/// Lógica pura (solo Foundation) para probarla con Scripts/pruebas_vivo.swift.
enum VivoModelo: UInt8, CaseIterable {
    case nano = 0
    case medium = 1

    var nombre: String { self == .nano ? "Nano" : "Medium" }
    /// Nombre del modelo CoreML (RFDETRNano.mlpackage / .mlmodelc) que busca la app.
    var archivo: String { self == .nano ? "RFDETRNano" : "RFDETRMedium" }
    /// Orden de las clases de salida (modelos/clases.json y modelos/medium_v3/clases.json de la rama `modelos`).
    var clases: [String] {
        switch self {
        case .nano: return ["arbitro", "arquero", "balon", "banca", "espectador", "jugador"]
        case .medium: return ["arbitro", "arquero_a", "arquero_b", "balon", "banca", "espectador", "jugador_a", "jugador_b"]
        }
    }
    /// Nano 1.2 (05-11-2026, "balón primero"): solo 2 clases, balón y jugador en cancha (jugador + arquero juntos).
    /// Se reconoce por las columnas de salida (2 clases + 1 extra = 3); un Nano viejo de 6 clases sigue funcionando.
    func clases(columnas: Int) -> [String] {
        if self == .nano && columnas <= 3 { return ["balon", "jugador"] }
        return clases
    }
}

/// Qué es cada clase del modelo, ya sin el detalle del nombre.
enum TipoDeteccion: Equatable {
    case jugador
    case arquero
    case arbitro
    case balon
    case otro      // banca, espectador
}

struct ClaseModelo: Equatable {
    var tipo: TipoDeteccion
    /// Equipo que trae el propio modelo (solo Medium: 0 = _a, 1 = _b). No es el mismo A/B del k-means.
    var equipoModelo: Int?

    static func desdeNombre(_ nombre: String) -> ClaseModelo {
        var base = nombre.lowercased()
        var equipo: Int?
        if base.hasSuffix("_a") { equipo = 0; base.removeLast(2) } else if base.hasSuffix("_b") { equipo = 1; base.removeLast(2) }
        switch base {
        case "jugador": return ClaseModelo(tipo: .jugador, equipoModelo: equipo)
        case "arquero": return ClaseModelo(tipo: .arquero, equipoModelo: equipo)
        case "arbitro": return ClaseModelo(tipo: .arbitro, equipoModelo: nil)
        case "balon", "pelota": return ClaseModelo(tipo: .balon, equipoModelo: nil)
        default: return ClaseModelo(tipo: .otro, equipoModelo: nil)
        }
    }
}

/// Caja detectada, normalizada al cuadro completo (0…1). Como el preproceso estira el cuadro a 448×448 sin bandas,
/// las coordenadas del modelo ya son las del cuadro original.
struct CajaDetectada: Equatable {
    var clase: ClaseModelo
    var indiceClase: Int
    var confianza: Double
    var cx: Double, cy: Double, w: Double, h: Double

    var x1: Double { cx - w / 2 }
    var y1: Double { cy - h / 2 }
    var x2: Double { cx + w / 2 }
    var y2: Double { cy + h / 2 }
    /// Punto de apoyo: centro inferior de la caja (los pies).
    var pieX: Double { cx }
    var pieY: Double { y2 }

    func iou(_ o: CajaDetectada) -> Double {
        let ix = max(0, min(x2, o.x2) - max(x1, o.x1))
        let iy = max(0, min(y2, o.y2) - max(y1, o.y1))
        let inter = ix * iy
        let union = w * h + o.w * o.h - inter
        return union > 0 ? inter / union : 0
    }
}

enum PostprocesoRFDETR {
    @inline(__always) static func sigmoid(_ x: Float) -> Double { 1 / (1 + exp(-Double(x))) }

    /// - cajas: Q×4 (cx, cy, w, h normalizados), en orden fila mayor.
    /// - logits: Q×C. Si C es mayor que la lista de clases (p. ej. una clase "fondo" extra), esas columnas se ignoran.
    /// - umbral: confianza mínima (0…1), después de la sigmoid.
    /// - topK: máximo de detecciones a devolver (las de mayor confianza).
    /// Cada consulta aporta como mucho una detección: la de su clase de mayor puntaje.
    static func procesar(cajas: [Float], logits: [Float], consultas: Int, clasesSalida: Int,
                         nombres: [String], umbral: Double, topK: Int = 100, nmsIoU: Double = 0.7) -> [CajaDetectada] {
        guard consultas > 0, clasesSalida > 0, cajas.count >= consultas * 4, logits.count >= consultas * clasesSalida else { return [] }
        let utiles = min(clasesSalida, nombres.count)
        let catalogo = nombres.map(ClaseModelo.desdeNombre)
        // logit mínimo equivalente al umbral: evita calcular exp en las ~300 consultas vacías.
        let u = max(1e-6, min(1 - 1e-6, umbral))
        let logitMinimo = Float(log(u / (1 - u)))
        var salida: [CajaDetectada] = []
        for q in 0..<consultas {
            var mejor = -1
            var mejorLogit = -Float.infinity
            let base = q * clasesSalida
            for c in 0..<utiles where logits[base + c] > mejorLogit { mejorLogit = logits[base + c]; mejor = c }
            guard mejor >= 0, mejorLogit >= logitMinimo, mejorLogit.isFinite else { continue }
            let b = q * 4
            let cx = Double(cajas[b]), cy = Double(cajas[b + 1]), w = Double(cajas[b + 2]), h = Double(cajas[b + 3])
            guard cx.isFinite, cy.isFinite, w.isFinite, h.isFinite, w > 0, h > 0 else { continue }
            salida.append(CajaDetectada(clase: catalogo[mejor], indiceClase: mejor, confianza: sigmoid(mejorLogit),
                                        cx: cx, cy: cy, w: w, h: h))
        }
        salida.sort { $0.confianza > $1.confianza }
        // RF-DETR no necesita NMS, pero Medium a veces repite la misma persona como jugador_a y jugador_b en dos
        // consultas: se deja la de mayor confianza (solo entre personas, o entre pelotas).
        var filtradas: [CajaDetectada] = []
        for c in salida where filtradas.count < topK {
            let esBalon = c.clase.tipo == .balon
            if !filtradas.contains(where: { ($0.clase.tipo == .balon) == esBalon && $0.iou(c) > nmsIoU }) { filtradas.append(c) }
        }
        return filtradas
    }
}
