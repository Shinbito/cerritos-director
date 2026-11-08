// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/VivoDetector.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import CoreImage
import CoreML
import CoreVideo
import Foundation
import ImageIO

/// RF-DETR en CoreML (MLProgram fp16, compute units .all → Neural Engine cuando se puede).
/// Busca el modelo en este orden:
///   1. dentro de la app: RFDETRNano.mlmodelc / RFDETRMedium.mlmodelc (los mete Scripts/crear_ipa.sh o el workflow);
///   2. compilado antes en Application Support/Modelos/;
///   3. en Documentos (Finder/iTunes → Compartir archivos): .mlmodelc, .mlpackage o .mlmodel; los dos últimos se
///      compilan en el teléfono la primera vez (tarda unos segundos) y quedan guardados en Application Support.
final class DetectorRFDETR {
    let modelo: VivoModelo
    static let lado = 448
    private let ml: MLModel
    private let nombreEntrada: String
    private let entradaEsImagen: Bool
    private let contexto = CIContext(options: [.cacheIntermediates: false])
    private var bufferEntrada: CVPixelBuffer?
    private var tensorEntrada: MLMultiArray?

    enum Falla: LocalizedError {
        case sinModelo(String)
        case formato(String)
        var errorDescription: String? {
            switch self {
            case .sinModelo(let n): return "Falta el modelo \(n) (ver VIVO.md)"
            case .formato(let t): return "Modelo con formato inesperado: \(t)"
            }
        }
    }

    init(modelo: VivoModelo) throws {
        self.modelo = modelo
        let url = try DetectorRFDETR.ubicar(modelo)
        let configuracion = MLModelConfiguration()
        configuracion.computeUnits = .all
        ml = try MLModel(contentsOf: url, configuration: configuracion)
        guard let primera = ml.modelDescription.inputDescriptionsByName.first else { throw Falla.formato("sin entrada") }
        nombreEntrada = primera.key
        entradaEsImagen = primera.value.type == .image
        if !entradaEsImagen {
            guard primera.value.type == .multiArray else { throw Falla.formato("entrada \(primera.key)") }
            tensorEntrada = try MLMultiArray(shape: [1, 3, NSNumber(value: Self.lado), NSNumber(value: Self.lado)], dataType: .float32)
        }
    }

    static func disponible(_ modelo: VivoModelo) -> Bool { (try? ubicar(modelo, compilar: false)) != nil }

    private static func ubicar(_ modelo: VivoModelo, compilar: Bool = true) throws -> URL {
        let fm = FileManager.default
        let nombre = modelo.archivo
        if let url = Bundle.main.url(forResource: nombre, withExtension: "mlmodelc") { return url }
        let documentos = fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let soporte = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Modelos")
        let compilado = soporte.appendingPathComponent(nombre + ".mlmodelc")
        let enDocumentos = documentos.appendingPathComponent(nombre + ".mlmodelc")
        if fm.fileExists(atPath: enDocumentos.path) { return enDocumentos }
        let fuentes = ["mlpackage", "mlmodel"].map { documentos.appendingPathComponent(nombre + "." + $0) }
            .filter { fm.fileExists(atPath: $0.path) }
        if fm.fileExists(atPath: compilado.path) {
            // Si el usuario dejó una versión nueva en Documentos, se vuelve a compilar.
            let fechaCompilado = (try? fm.attributesOfItem(atPath: compilado.path)[.modificationDate] as? Date) ?? .distantPast
            let fechaFuente = fuentes.compactMap { try? fm.attributesOfItem(atPath: $0.path)[.modificationDate] as? Date }.max()
            if fechaFuente == nil || fechaFuente! <= fechaCompilado { return compilado }
        }
        guard let fuente = fuentes.first else { throw Falla.sinModelo(nombre) }
        guard compilar else { return fuente }
        let temporal = try MLModel.compileModel(at: fuente)
        try fm.createDirectory(at: soporte, withIntermediateDirectories: true)
        if fm.fileExists(atPath: compilado.path) { try fm.removeItem(at: compilado) }
        try fm.moveItem(at: temporal, to: compilado)
        return compilado
    }

    /// Imagen 448×448 BGRA del último cuadro analizado (para leer el color de las camisetas sin otra copia).
    var entrada: CVPixelBuffer? { bufferEntrada }

    /// Cuadro de la cámara (BGRA) → detecciones normalizadas al cuadro completo.
    func detectar(_ cuadro: CIImage, umbral: Double) throws -> [CajaDetectada] {
        let entrada = try preparar(cuadro)
        let valor: MLFeatureValue
        if entradaEsImagen { valor = MLFeatureValue(pixelBuffer: entrada) } else {
            llenarTensor(desde: entrada)
            valor = MLFeatureValue(multiArray: tensorEntrada!)
        }
        let salida = try ml.prediction(from: MLDictionaryFeatureProvider(dictionary: [nombreEntrada: valor]))
        var arreglos: [(String, MLMultiArray)] = []
        for n in salida.featureNames { if let a = salida.featureValue(for: n)?.multiArrayValue { arreglos.append((n, a)) } }
        let cajasML = arreglos.first { $0.0 == "dets" }?.1 ?? arreglos.first { $0.1.shape.last?.intValue == 4 }?.1
        let logitsML = arreglos.first { $0.0 == "labels" }?.1 ?? arreglos.first { $0.1 !== cajasML }?.1
        guard let cajasML, let logitsML, cajasML.shape.count >= 2, logitsML.shape.count >= 2 else {
            throw Falla.formato("salidas \(arreglos.map { $0.0 })")
        }
        let consultas = cajasML.shape[cajasML.shape.count - 2].intValue
        let clases = logitsML.shape[logitsML.shape.count - 1].intValue
        guard logitsML.shape[logitsML.shape.count - 2].intValue == consultas else { throw Falla.formato("consultas distintas") }
        return PostprocesoRFDETR.procesar(cajas: Self.plano(cajasML), logits: Self.plano(logitsML), consultas: consultas,
                                          clasesSalida: clases, nombres: modelo.clases(columnas: clases), umbral: umbral)
    }

    /// Estira el cuadro completo a 448×448 sin bandas (igual que el entrenamiento de RF-DETR): así las cajas
    /// normalizadas del modelo son también coordenadas normalizadas del cuadro original.
    private func preparar(_ cuadro: CIImage) throws -> CVPixelBuffer {
        if bufferEntrada == nil {
            let atributos: [String: Any] = [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
                                            kCVPixelBufferMetalCompatibilityKey as String: true]
            var b: CVPixelBuffer?
            CVPixelBufferCreate(kCFAllocatorDefault, Self.lado, Self.lado, kCVPixelFormatType_32BGRA, atributos as CFDictionary, &b)
            bufferEntrada = b
        }
        guard let destino = bufferEntrada else { throw Falla.formato("no se pudo crear el búfer de entrada") }
        let e = cuadro.extent
        let escalado = cuadro.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
            .transformed(by: CGAffineTransform(scaleX: CGFloat(Self.lado) / e.width, y: CGFloat(Self.lado) / e.height))
        contexto.render(escalado, to: destino, bounds: CGRect(x: 0, y: 0, width: Self.lado, height: Self.lado),
                        colorSpace: CGColorSpaceCreateDeviceRGB())
        return destino
    }

    /// Solo para modelos convertidos con --tensor: BGRA → RGB planar normalizado ImageNet.
    private func llenarTensor(desde b: CVPixelBuffer) {
        guard let tensor = tensorEntrada else { return }
        CVPixelBufferLockBaseAddress(b, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(b) else { return }
        let fila = CVPixelBufferGetBytesPerRow(b)
        let px = base.assumingMemoryBound(to: UInt8.self)
        let destino = tensor.dataPointer.assumingMemoryBound(to: Float.self)
        let plano = Self.lado * Self.lado
        let media: [Float] = [0.485, 0.456, 0.406], desvio: [Float] = [0.229, 0.224, 0.225]
        for y in 0..<Self.lado {
            for x in 0..<Self.lado {
                let o = y * fila + x * 4, i = y * Self.lado + x
                destino[i] = (Float(px[o + 2]) / 255 - media[0]) / desvio[0]
                destino[plano + i] = (Float(px[o + 1]) / 255 - media[1]) / desvio[1]
                destino[2 * plano + i] = (Float(px[o]) / 255 - media[2]) / desvio[2]
            }
        }
    }

    /// Copia las dos últimas dimensiones a un arreglo plano respetando los strides (CoreML puede rellenar filas).
    static func plano(_ a: MLMultiArray) -> [Float] {
        let n = a.shape.count
        let filas = a.shape[n - 2].intValue, columnas = a.shape[n - 1].intValue
        let sf = a.strides[n - 2].intValue, sc = a.strides[n - 1].intValue
        var salida = [Float](repeating: 0, count: filas * columnas)
        if a.dataType == .float32 {
            let p = a.dataPointer.assumingMemoryBound(to: Float.self)
            for f in 0..<filas { for c in 0..<columnas { salida[f * columnas + c] = p[f * sf + c * sc] } }
        } else if a.dataType == .double {
            let p = a.dataPointer.assumingMemoryBound(to: Double.self)
            for f in 0..<filas { for c in 0..<columnas { salida[f * columnas + c] = Float(p[f * sf + c * sc]) } }
        } else {
            // fp16 u otro: más lento pero general (300×10 valores, menos de 1 ms).
            let prefijo = [NSNumber](repeating: 0, count: n - 2)
            for f in 0..<filas {
                for c in 0..<columnas {
                    salida[f * columnas + c] = a[prefijo + [NSNumber(value: f), NSNumber(value: c)]].floatValue
                }
            }
        }
        return salida
    }

    /// JPEG del cuadro completo (mismas coordenadas que el detector) con el ancho pedido.
    func jpeg(_ cuadro: CIImage, ancho: Int, calidad: Double) -> (datos: Data, ancho: Int, alto: Int)? {
        Self.jpeg(cuadro, ancho: ancho, calidad: calidad, contexto: contexto)
    }
    static func jpeg(_ cuadro: CIImage, ancho: Int, calidad: Double, contexto: CIContext) -> (datos: Data, ancho: Int, alto: Int)? {
        let e = cuadro.extent
        guard e.width > 0, e.height > 0 else { return nil }
        let w = max(64, min(Int(e.width), ancho))
        let h = max(1, Int((Double(w) * Double(e.height) / Double(e.width)).rounded()))
        let imagen = cuadro.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
            .transformed(by: CGAffineTransform(scaleX: CGFloat(w) / e.width, y: CGFloat(h) / e.height))
            .cropped(to: CGRect(x: 0, y: 0, width: w, height: h))
        let opciones = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): calidad]
        guard let datos = contexto.jpegRepresentation(of: imagen, colorSpace: CGColorSpaceCreateDeviceRGB(), options: opciones)
        else { return nil }
        return (datos, w, h)
    }
}
