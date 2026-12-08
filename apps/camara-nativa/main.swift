// camara-nativa: puente entre una cámara nativa de macOS (el iPhone por Cámara de Continuidad, sin app en el iPhone)
// y Cerritos Director. Por fuera habla exactamente como el receptor USB (iphone-obs/windows-python/recibir_iphone.py):
//   GET  /                 página para la fuente de navegador de OBS
//   GET  /stream.mjpg      video en vivo (MJPEG, siempre el último cuadro; ?espera=N para clientes que graban)
//   GET  /foto.jpg         último cuadro
//   GET  /estado           {conectado, grabando, fps, estado, ...}
//   POST /contexto /grabar /detener /fps   (X-Cerritos: 1 y la credencial local: Authorization: Bearer <token>)
//   GET  /ajustes, POST /ajustes   resolución, fps, Mbps, códec, audio y calidad de la vista (se guardan por cámara)
//   GET  /grabaciones, GET /grabaciones/{id} (Range), POST /grabaciones/{id}/copiado   (protocol/TRANSFERENCIA.md)
// La diferencia: el video llega por macOS (AVFoundation) y la grabación del partido se hace en este Mac
// (archivo listo al instante, MP4 fragmentado: si se corta la luz no se pierde lo grabado).
//
// Uso:  camara-nativa --listar                         -> "<id> <nombre>" por cada iPhone que macOS ve como cámara
//       camara-nativa --id <id> --puerto 8090 [--fps 25|30|50|60] [--carpeta DIR] [--sin-audio]

import Foundation
import AVFoundation
import CoreMediaIO
import VideoToolbox
import CoreImage
import CoreMedia
import Network
import CryptoKit
import Security

setvbuf(stdout, nil, _IOLBF, 0)
let ARGS = CommandLine.arguments
func arg(_ n: String) -> String? {
    guard let i = ARGS.firstIndex(of: n), i + 1 < ARGS.count else { return nil }
    return ARGS[i + 1]
}
func log(_ t: String) { print("camara-nativa: " + t) }
func ahora() -> Double { ProcessInfo.processInfo.systemUptime }   // reloj monótono (s)

// MARK: - Dispositivos

/// Un iPhone (o iPad) que macOS expone como cámara: Cámara de Continuidad, por cable o inalámbrica.
func esIphone(_ d: AVCaptureDevice) -> Bool {
    d.deviceType == .continuityCamera || d.modelID.hasPrefix("iPhone") || d.modelID.hasPrefix("iPad")
}
/// La PANTALLA de un iPhone por cable (lo mismo que usan OBS y QuickTime): no pide la misma cuenta de Apple ni app en
/// el iPhone, y nada se guarda en el teléfono. macOS sólo las muestra si se le pide con esta propiedad.
func permitirPantallas() {
    var p = CMIOObjectPropertyAddress(mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyAllowScreenCaptureDevices),
                                      mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
                                      mElement: CMIOObjectPropertyElement(kCMIOObjectPropertyElementMain))
    var si: UInt32 = 1
    CMIOObjectSetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &p, 0, nil, UInt32(MemoryLayout<UInt32>.size), &si)
}
func esPantalla(_ d: AVCaptureDevice) -> Bool { d.modelID == "iOS Device" }
let BUSCA_PANTALLAS = AVCaptureDevice.DiscoverySession(deviceTypes: [.external], mediaType: .muxed, position: .unspecified)
func pantallasIphone() -> [AVCaptureDevice] { BUSCA_PANTALLAS.devices.filter(esPantalla) }
func camarasIphone() -> [AVCaptureDevice] {
    AVCaptureDevice.DiscoverySession(deviceTypes: [.continuityCamera, .external], mediaType: .video, position: .unspecified)
        .devices.filter(esIphone)
}
permitirPantallas()
/// El micrófono del mismo iPhone: comparte el identificador salvo los últimos caracteres (…01 cámara, …03 micrófono).
func microfono(de cam: AVCaptureDevice) -> AVCaptureDevice? {
    let base = String(cam.uniqueID.dropLast(8))
    guard base.count >= 12 else { return nil }
    return AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified)
        .devices.first { $0.uniqueID.hasPrefix(base) && $0.uniqueID != cam.uniqueID }
}

if ARGS.contains("--listar") {
    for d in camarasIphone() { print("\(d.uniqueID) \(d.localizedName)") }
    _ = pantallasIphone()
    RunLoop.main.run(until: Date().addingTimeInterval(2.5))   // las pantallas aparecen un momento después de pedirlas
    for d in pantallasIphone() { print("\(d.uniqueID) Pantalla de \(d.localizedName)") }
    exit(0)
}

let ID = arg("--id") ?? ""
if ID.isEmpty {
    FileHandle.standardError.write("uso: camara-nativa --listar | --id <id> --puerto <n> [--fps 30|60] [--carpeta DIR]\n".data(using: .utf8)!)
    exit(64)
}
let PUERTO = UInt16(arg("--puerto") ?? "8090") ?? 8090
let CON_AUDIO = !ARGS.contains("--sin-audio")
let CARPETA: URL = {
    if let c = arg("--carpeta") { return URL(fileURLWithPath: c, isDirectory: true) }
    let seguro = ID.replacingOccurrences(of: "[^A-Za-z0-9-]", with: "_", options: .regularExpression)
    return FileManager.default.urls(for: .moviesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Cerritos/Cámara nativa/\(seguro)", isDirectory: true)
}()
try? FileManager.default.createDirectory(at: CARPETA, withIntermediateDirectories: true)

// MARK: - Ajustes de la cámara (menú de la cabina). Se guardan en <carpeta>/ajustes.json.

struct Ajustes: Codable, Equatable {
    var resolucion = "1920x1080"     // ancho×alto de la cámara
    var fps = 30                     // 25, 30, 50 o 60 (50 evita el parpadeo de los focos con luz de 50 Hz)
    var mbps = 0                     // tasa de la grabación; 0 = automática (H.264 15/20 Mbps, HEVC 60 % de eso)
    var codec = "h264"               // h264 | hevc (HEVC: mitad de tamaño, algunos editores viejos no lo abren)
    var audio = true                 // grabar el sonido del iPhone
    var vista = 85                   // calidad JPEG de la imagen en vivo (OBS, VAR, cabina): 60–95
    static let fpsValidos = [25, 30, 50, 60]
    static let codecs = ["h264", "hevc"]
    var dict: [String: Any] { ["resolucion": resolucion, "fps": fps, "mbps": mbps, "codec": codec, "audio": audio, "vista": vista] }
    /// Aplica los campos de `d` que vengan. Devuelve el error en español si alguno no vale.
    mutating func mezclar(_ d: [String: Any], resoluciones: [String]) -> String? {
        var n = self
        if let v = d["resolucion"] { guard let x = v as? String, resoluciones.contains(x) else { return "resolución no disponible en esta cámara" }; n.resolucion = x }
        if let v = d["fps"] { guard let x = v as? Int, Ajustes.fpsValidos.contains(x) else { return "fps debe ser 25, 30, 50 o 60" }; n.fps = x }
        if let v = d["mbps"] { guard let x = v as? Int, x == 0 || (4...60).contains(x) else { return "Mbps debe ser 0 (automático) o entre 4 y 60" }; n.mbps = x }
        if let v = d["codec"] { guard let x = v as? String, Ajustes.codecs.contains(x) else { return "códec debe ser h264 o hevc" }; n.codec = x }
        if let v = d["audio"] { guard let x = v as? Bool else { return "audio debe ser sí o no" }; n.audio = x }
        if let v = d["vista"] { guard let x = v as? Int, (60...95).contains(x) else { return "calidad de la vista entre 60 y 95" }; n.vista = x }
        self = n; return nil
    }
}
let ARCHIVO_AJUSTES = CARPETA.appendingPathComponent("ajustes.json")
var AJUSTES: Ajustes = {
    var a = (try? JSONDecoder().decode(Ajustes.self, from: Data(contentsOf: ARCHIVO_AJUSTES))) ?? Ajustes()
    if let f = arg("--fps").flatMap(Int.init), Ajustes.fpsValidos.contains(f) { a.fps = f }   // la línea de comandos manda
    if !CON_AUDIO { a.audio = false }
    return a
}()
func guardarAjustes() { try? JSONEncoder().encode(AJUSTES).write(to: ARCHIVO_AJUSTES, options: .atomic) }

if ARGS.contains("--gimbal") { log("--gimbal ignorado: la cámara nativa no lleva órdenes al gimbal (usa Bluetooth del PC / TOKQI)") }

// MARK: - Último cuadro (como Ultimo en recibir_iphone.py)

final class Cuadros {
    let cond = NSCondition()
    private(set) var jpeg: Data?
    private(set) var n = 0
    private(set) var hora = 0.0
    private(set) var fps = 0
    private var cuenta = 0, seg = ahora()
    private var procesado: [Double] = []
    var estado = "esperando iPhone"
    var ancho = 0, alto = 0

    func poner(_ d: Data, ms: Double) {
        cond.lock()
        jpeg = d; n += 1; hora = ahora(); cuenta += 1
        if hora - seg >= 1 { fps = cuenta; cuenta = 0; seg = hora }
        procesado.append(ms); if procesado.count > 600 { procesado.removeFirst(procesado.count - 600) }
        cond.broadcast()
        cond.unlock()
    }
    /// Sin cuadros nuevos por más de 2 s = cámara cortada (no se sirve la imagen congelada).
    func vigente() -> Data? {
        cond.lock(); defer { cond.unlock() }
        return ahora() - hora <= 2 ? jpeg : nil
    }
    /// Espera un cuadro distinto de `visto` (hasta `segundos`).
    func esperar(distinto visto: Int, segundos: Double) -> (Data?, Int, Double) {
        cond.lock(); defer { cond.unlock() }
        let limite = Date().addingTimeInterval(segundos)
        while n == visto && cond.wait(until: limite) {}
        return (ahora() - hora <= 2 ? jpeg : nil, n, hora)
    }
    func percentiles() -> (Double?, Double?) {
        cond.lock(); defer { cond.unlock() }
        let s = procesado.sorted()
        guard !s.isEmpty else { return (nil, nil) }
        return (s[s.count / 2], s[min(s.count - 1, Int(Double(s.count) * 0.95))])
    }
}
let CUADROS = Cuadros()

// MARK: - JPEG por hardware (VideoToolbox), con respaldo en Core Image

final class CodificadorJPEG {
    private var sesion: VTCompressionSession?
    private var w = 0, h = 0
    private var calidad: Double
    private lazy var ci = CIContext(options: [.cacheIntermediates: false])
    private var usarCI = false
    init(calidad: Double) { self.calidad = calidad }
    /// Llamar desde la cola de captura: la sesión se rehace en el siguiente cuadro.
    func ponerCalidad(_ q: Double) { calidad = q; w = 0 }

    func codificar(_ pb: CVPixelBuffer, pts: CMTime, listo: @escaping (Data) -> Void) {
        let W = CVPixelBufferGetWidth(pb), H = CVPixelBufferGetHeight(pb)
        if !usarCI && (sesion == nil || W != w || H != h) { crear(W, H) }
        guard !usarCI, let s = sesion else {
            if let d = ci.jpegRepresentation(of: CIImage(cvPixelBuffer: pb), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                                             options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: calidad]) {
                listo(d)
            }
            return
        }
        VTCompressionSessionEncodeFrame(s, imageBuffer: pb, presentationTimeStamp: pts, duration: .invalid,
                                        frameProperties: nil, infoFlagsOut: nil) { status, _, sb in
            guard status == noErr, let sb, let bb = CMSampleBufferGetDataBuffer(sb) else { return }
            let largo = CMBlockBufferGetDataLength(bb)
            var d = Data(count: largo)
            d.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(bb, atOffset: 0, dataLength: largo, destination: $0.baseAddress!) }
            listo(d)
        }
    }

    private func crear(_ W: Int, _ H: Int) {
        if let s = sesion { VTCompressionSessionInvalidate(s); sesion = nil }
        var s: VTCompressionSession?
        let st = VTCompressionSessionCreate(allocator: nil, width: Int32(W), height: Int32(H), codecType: kCMVideoCodecType_JPEG,
                                            encoderSpecification: nil, imageBufferAttributes: nil, compressedDataAllocator: nil,
                                            outputCallback: nil, refcon: nil, compressionSessionOut: &s)
        guard st == noErr, let s else { log("JPEG por hardware no disponible (\(st)): uso Core Image"); usarCI = true; return }
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_Quality, value: calidad as CFNumber)
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        sesion = s; w = W; h = H
    }
}

// MARK: - Grabador sin espera (de iPhoneCam): archivo preparado de antemano, empieza en el siguiente cuadro

final class Grabador {
    enum Estado { case libre, armado, grabando, cerrando }
    private(set) var estado = Estado.libre            // solo en la cola de captura
    private typealias Preparado = (w: AVAssetWriter, v: AVAssetWriterInput, a: AVAssetWriterInput?, ancho: Int32, alto: Int32)
    private var preparado: Preparado?
    private var activo: Preparado?
    private var destino: URL?
    private(set) var inicioPTS = CMTime.invalid
    private var ultimoPTS = CMTime.invalid
    private var vioAudio = false
    let cola: DispatchQueue
    let videoOut: AVCaptureVideoDataOutput
    let audioOut: AVCaptureAudioDataOutput
    var alEmpezar: ((CMTime) -> Void)?
    var ajustes = Ajustes()                       // copia de AJUSTES (sólo en la cola de captura; la fija Camara)
    private var alTerminar: ((URL?, String?, CMTime, CMTime) -> Void)?
    private let tmp: URL

    init(cola: DispatchQueue, videoOut: AVCaptureVideoDataOutput, audioOut: AVCaptureAudioDataOutput, carpeta: URL) {
        self.cola = cola; self.videoOut = videoOut; self.audioOut = audioOut
        tmp = carpeta.appendingPathComponent(".preparando", isDirectory: true)
        try? FileManager.default.removeItem(at: tmp)          // restos de una sesión anterior
        try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    }

    var grabando: Bool { cola.sync { estado == .armado || estado == .grabando || estado == .cerrando } }

    func empezar(_ url: URL) { cola.async { guard self.estado == .libre else { return }; self.destino = url; self.estado = .armado } }

    /// Cierra el archivo. `listo(url, error, inicioPTS, finPTS)` en la cola de captura.
    func detener(_ listo: @escaping (URL?, String?, CMTime, CMTime) -> Void) {
        cola.async {
            switch self.estado {
            case .armado:
                self.estado = .libre; listo(nil, "no llegó video de la cámara", .invalid, .invalid)
            case .grabando:
                guard let a = self.activo else { return }
                self.estado = .cerrando
                a.v.markAsFinished(); a.a?.markAsFinished()
                let ini = self.inicioPTS, fin = self.ultimoPTS
                if fin.isValid { a.w.endSession(atSourceTime: fin) }
                a.w.finishWriting {
                    self.cola.async {
                        var err: String? = a.w.status == .completed ? nil : (a.w.error?.localizedDescription ?? "error al guardar")
                        var out: URL?
                        if err == nil, let d = self.destino {
                            do { try FileManager.default.moveItem(at: a.w.outputURL, to: d); out = d } catch { err = error.localizedDescription }
                        }
                        self.activo = nil; self.estado = .libre
                        listo(out, err, ini, fin)
                    }
                }
            default: listo(nil, "no estaba grabando", .invalid, .invalid)
            }
        }
    }

    func invalidar() { cola.async { if self.estado == .libre { self.descartar(); self.vioAudio = false } } }

    private func descartar() {
        if let p = preparado { p.w.cancelWriting(); try? FileManager.default.removeItem(at: p.w.outputURL) }
        preparado = nil
    }

    private func preparar(_ sb: CMSampleBuffer) {
        guard let fd = CMSampleBufferGetFormatDescription(sb) else { return }
        let d = CMVideoFormatDescriptionGetDimensions(fd)
        if let p = preparado, p.ancho == d.width, p.alto == d.height { return }
        descartar()
        let hevc = ajustes.codec == "hevc", fps = ajustes.fps
        let tipo: AVVideoCodecType = hevc ? .hevc : .h264
        guard d.width > 0, var vs = videoOut.recommendedVideoSettings(forVideoCodecType: tipo, assetWriterOutputFileType: .mp4) else { return }
        vs[AVVideoWidthKey] = Int(d.width); vs[AVVideoHeightKey] = Int(d.height)
        // Tasa fija como la app Cerritos Cámara (15-25 Mbps): la automática baja a ~2 Mbps y el pasto se ve en bloques.
        let escala = Double(Int(d.width) * Int(d.height)) / (1920 * 1080)
        var comp = vs[AVVideoCompressionPropertiesKey] as? [String: Any] ?? [:]
        let auto = (fps >= 50 ? 20e6 : 15e6) * max(escala, 0.25) * (hevc ? 0.6 : 1)
        comp[AVVideoAverageBitRateKey] = ajustes.mbps > 0 ? ajustes.mbps * 1_000_000 : Int(auto)
        comp[AVVideoExpectedSourceFrameRateKey] = fps
        vs[AVVideoCompressionPropertiesKey] = comp
        if ProcessInfo.processInfo.environment["CAMARA_NATIVA_DEBUG"] != nil { log("ajustes de video: \(vs)") }
        let url = tmp.appendingPathComponent(UUID().uuidString + ".mp4")
        guard let w = try? AVAssetWriter(outputURL: url, fileType: .mp4) else { return }
        w.movieFragmentInterval = CMTime(seconds: 10, preferredTimescale: 600)   // si se corta, lo grabado se puede abrir
        let vi = AVAssetWriterInput(mediaType: .video, outputSettings: vs)
        vi.expectsMediaDataInRealTime = true
        guard w.canAdd(vi) else { return }
        w.add(vi)
        var ai: AVAssetWriterInput?
        if ajustes.audio, audioOut.connection(with: .audio) != nil, let aset = audioOut.recommendedAudioSettingsForAssetWriter(writingTo: .mp4) {
            let i = AVAssetWriterInput(mediaType: .audio, outputSettings: aset)
            i.expectsMediaDataInRealTime = true
            if w.canAdd(i) { w.add(i); ai = i }
        }
        guard w.startWriting() else { return }
        preparado = (w, vi, ai, d.width, d.height)
    }

    /// Llamar desde la cola de captura.
    func video(_ sb: CMSampleBuffer) {
        let pts = CMSampleBufferGetPresentationTimeStamp(sb)
        switch estado {
        case .libre:
            if !ajustes.audio || audioOut.connection(with: .audio) == nil || vioAudio { preparar(sb) }
        case .armado:
            preparar(sb)
            guard let p = preparado else { return }
            preparado = nil; activo = p
            inicioPTS = pts; ultimoPTS = pts
            p.w.startSession(atSourceTime: pts)
            if p.v.isReadyForMoreMediaData { p.v.append(sb) }
            estado = .grabando
            alEmpezar?(pts)
        case .grabando:
            if let v = activo?.v, v.isReadyForMoreMediaData { v.append(sb); ultimoPTS = pts }
        case .cerrando: break
        }
    }
    func audio(_ sb: CMSampleBuffer) {
        vioAudio = true
        let pts = CMSampleBufferGetPresentationTimeStamp(sb)
        if estado == .grabando, let a = activo?.a, inicioPTS.isValid, pts >= inicioPTS, a.isReadyForMoreMediaData { a.append(sb) }
    }
}

// MARK: - Grabaciones para el Director (protocol/TRANSFERENCIA.md)

/// Convierte un tiempo del reloj de captura (reloj del sistema) a milisegundos Unix.
func unixMs(_ pts: CMTime) -> Int64? {
    guard pts.isValid else { return nil }
    let atras = CMClockGetTime(CMClockGetHostTimeClock()).seconds - pts.seconds
    return Int64(((Date().timeIntervalSince1970 - atras) * 1000).rounded())
}

final class Grabaciones {
    private let archivo: URL
    private let q = DispatchQueue(label: "grabaciones")
    private var lista: [[String: Any]] = []      // anuncios + "archivo", "listo", "copiado"
    var contexto: [String: Any] = [:]            // último POST /contexto
    private var tramo: [String: Any] = [:]       // contexto con el que empezó la grabación en curso

    init(carpeta: URL) {
        archivo = carpeta.appendingPathComponent("grabaciones.json")
        if let d = try? Data(contentsOf: archivo), let l = try? JSONSerialization.jsonObject(with: d) as? [[String: Any]] { lista = l }
        // Si se cortó mientras calculaba el SHA-256, se vuelve a calcular.
        for g in lista where (g["listo"] as? Bool) != true { if let id = g["id"] as? String { calcularHash(id) } }
    }
    private func guardar() {
        if let d = try? JSONSerialization.data(withJSONObject: lista, options: [.prettyPrinted]) { try? d.write(to: archivo, options: .atomic) }
    }
    private static func clave(_ v: Any?) -> String { v.map { "\($0)" } ?? "" }

    func ponerContexto(_ c: [String: Any], grabando: Bool) {
        q.sync {
            // {"limpiar":true}: Cerritos ya no tiene partido; lo próximo se graba sin nombre de partido.
            if (c["limpiar"] as? Bool) == true { contexto = [:]; return }
            contexto = c
            // «Un anuncio ya existente puede repetirse para marcarlo como último»: cierre del tiempo sin estar grabando.
            if (c["cerrar_periodo"] as? Bool) == true && !grabando {
                let f = Grabaciones.clave(c["fixture"]), p = (c["periodo"] as? Int) ?? 1
                if let i = lista.lastIndex(where: { Grabaciones.clave($0["fixture"]) == f && ($0["periodo"] as? Int) == p }) {
                    lista[i]["ultimo_del_periodo"] = true; guardar()
                }
            }
        }
    }

    /// Nombre del archivo nuevo: "<fecha> <local> vs <visita> - 1T.mp4" (segmentos: " - 1T (2).mp4").
    func nuevoTramo(carpeta: URL) -> URL {
        q.sync {
            tramo = contexto
            let fixture = contexto["fixture"], periodo = (contexto["periodo"] as? Int) ?? 1
            var nombre: String
            if fixture != nil {
                let seg = lista.filter { Grabaciones.clave($0["fixture"]) == Grabaciones.clave(fixture) && ($0["periodo"] as? Int) == periodo }.count + 1
                tramo["segmento"] = seg
                let fecha = (contexto["fecha"] as? String) ?? ISO8601DateFormatter.string(from: Date(), timeZone: .current, formatOptions: [.withFullDate])
                if let l = contexto["equipo_local"] as? String, let v = contexto["equipo_visitante"] as? String, !l.isEmpty, !v.isEmpty {
                    nombre = "\(fecha) \(l) vs \(v) - \(periodo)T"
                } else { nombre = "\(fecha) Cerritos \(Grabaciones.clave(fixture)) - \(periodo)T" }
                if seg > 1 { nombre += " (\(seg))" }
            } else {
                let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd HH.mm.ss"
                nombre = "Cerritos \(f.string(from: Date()))"
            }
            nombre = nombre.replacingOccurrences(of: "[/:\\\\]", with: "-", options: .regularExpression)
            var url = carpeta.appendingPathComponent(nombre + ".mp4"), n = 2
            while FileManager.default.fileExists(atPath: url.path) { url = carpeta.appendingPathComponent("\(nombre) [\(n)].mp4"); n += 1 }
            return url
        }
    }

    /// Archivo cerrado: se anuncia cuando termina el SHA-256. Sin partido (sin contexto) queda sólo en el Mac.
    func cerrado(_ url: URL, inicio: CMTime, fin: CMTime) {
        q.sync {
            let c = tramo
            guard let fixture = c["fixture"] else { log("grabación sin partido (sin contexto): queda en \(url.path)"); return }
            let id = "nativa-\(Int64(Date().timeIntervalSince1970 * 1000))"
            var g: [String: Any] = ["id": id, "nombre": url.lastPathComponent, "archivo": url.path, "fixture": fixture,
                                    "periodo": (c["periodo"] as? Int) ?? 1, "camara": (c["camara"] as? String) ?? "iPhone",
                                    "segmento": (c["segmento"] as? Int) ?? 1,
                                    "ultimo_del_periodo": (contexto["cerrar_periodo"] as? Bool) ?? false,
                                    "listo": false, "copiado": false]
            for k in ["equipo_local", "equipo_visitante", "edicion", "etapa", "fecha"] { if let v = c[k] { g[k] = v } }
            if let a = unixMs(inicio), let b = unixMs(fin) { g["inicio_unix_ms"] = a; g["fin_unix_ms"] = b }
            lista.append(g); guardar()
            calcularHash(id)
        }
    }

    private func calcularHash(_ id: String) {
        DispatchQueue.global(qos: .utility).async {
            guard let ruta = self.q.sync(execute: { self.lista.first { $0["id"] as? String == id }?["archivo"] as? String }),
                  let fh = FileHandle(forReadingAtPath: ruta) else { return }
            var h = SHA256(), total: Int64 = 0
            while let d = try? fh.read(upToCount: 4 << 20), !d.isEmpty { h.update(data: d); total += Int64(d.count) }
            try? fh.close()
            let sha = h.finalize().map { String(format: "%02x", $0) }.joined()
            self.q.sync {
                if let i = self.lista.firstIndex(where: { $0["id"] as? String == id }) {
                    self.lista[i]["bytes"] = total; self.lista[i]["sha256"] = sha; self.lista[i]["listo"] = true; self.guardar()
                    log("lista para el Director: \(self.lista[i]["nombre"] ?? "") (\(total) bytes)")
                }
            }
        }
    }

    /// GET /grabaciones: anuncios pendientes (cerrados, con SHA, sin confirmar copiado).
    func anuncios() -> [[String: Any]] {
        q.sync {
            lista.filter { ($0["listo"] as? Bool) == true && ($0["copiado"] as? Bool) != true }.map { g in
                var a = g; a.removeValue(forKey: "archivo"); a.removeValue(forKey: "listo"); a.removeValue(forKey: "copiado"); return a
            }
        }
    }
    func ruta(_ id: String) -> (String, Int64)? {
        q.sync {
            guard let g = lista.first(where: { $0["id"] as? String == id && ($0["listo"] as? Bool) == true }),
                  let r = g["archivo"] as? String, let b = g["bytes"] as? Int64 ?? (g["bytes"] as? Int).map(Int64.init) else { return nil }
            return (r, b)
        }
    }
    func copiado(_ id: String) -> Bool {
        q.sync {
            guard let i = lista.firstIndex(where: { $0["id"] as? String == id }) else { return false }
            lista[i]["copiado"] = true; guardar(); return true
        }
    }
}
let GRABACIONES = Grabaciones(carpeta: CARPETA)

// MARK: - Cámara

var cerrando = false   // el programa se está cerrando: no volver a abrir la cámara
final class Camara: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    let sesion = AVCaptureSession()
    let cola = DispatchQueue(label: "captura", qos: .userInteractive)
    let videoOut = AVCaptureVideoDataOutput()
    let audioOut = AVCaptureAudioDataOutput()
    lazy var grabador = Grabador(cola: cola, videoOut: videoOut, audioOut: audioOut, carpeta: CARPETA)
    let jpeg = CodificadorJPEG(calidad: Double(AJUSTES.vista) / 100)
    private(set) var dispositivo: AVCaptureDevice?
    private(set) var nombre = ""
    private(set) var fpsActivo = 0

    func arrancar() {
        sesion.beginConfiguration()
        sesion.sessionPreset = .high
        videoOut.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        videoOut.alwaysDiscardsLateVideoFrames = true
        videoOut.setSampleBufferDelegate(self, queue: cola)
        audioOut.setSampleBufferDelegate(self, queue: cola)
        if sesion.canAddOutput(videoOut) { sesion.addOutput(videoOut) }
        if sesion.canAddOutput(audioOut) { sesion.addOutput(audioOut) }
        sesion.commitConfiguration()
        let nc = NotificationCenter.default
        nc.addObserver(forName: AVCaptureDevice.wasConnectedNotification, object: nil, queue: .main) { _ in self.conectar() }
        nc.addObserver(forName: AVCaptureDevice.wasDisconnectedNotification, object: nil, queue: .main) { n in
            if (n.object as? AVCaptureDevice)?.uniqueID == ID { self.desconectar() }
        }
        nc.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: sesion, queue: .main) { n in
            let e = n.userInfo?[AVCaptureSessionErrorKey] as? NSError
            log("error de captura: \(e?.localizedDescription ?? "?") (\(e?.domain ?? "") \(e?.code ?? 0))")
            // El iPhone dejó de entregar (se desbloqueó, se alejó, se cortó el cable o el Wi-Fi/Bluetooth): se suelta la
            // cámara y el Timer de 3 s la vuelve a abrir sola. Antes quedaba pegado en este error hasta reiniciar.
            if self.grabador.grabando {   // lo grabado hasta aquí se cierra y se anuncia; el Director reintenta grabar
                self.grabador.detener { url, _, ini, fin in
                    if let url { GRABACIONES.cerrado(url, inicio: ini, fin: fin) }
                    DispatchQueue.main.async { self.desconectar() }
                }
            } else { self.desconectar() }
            CUADROS.estado = "el iPhone no entrega imagen (\(e?.localizedDescription ?? "error de captura")); reintentando…"
        }
        conectar()
        Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { _ in if self.dispositivo == nil { self.conectar() } }
    }

    func conectar() {
        guard !cerrando, dispositivo == nil, let d = AVCaptureDevice(uniqueID: ID) else { return }
        sesion.beginConfiguration()
        do {
            let vi = try AVCaptureDeviceInput(device: d)
            guard sesion.canAddInput(vi) else { throw NSError(domain: "camara-nativa", code: 1, userInfo: [NSLocalizedDescriptionKey: "la sesión no acepta la cámara"]) }
            sesion.addInput(vi)
            if CON_AUDIO, let m = microfono(de: d), let ai = try? AVCaptureDeviceInput(device: m), sesion.canAddInput(ai) {
                sesion.addInput(ai); log("audio: \(m.localizedName)")
            }
        } catch {
            sesion.commitConfiguration(); CUADROS.estado = "no se pudo abrir la cámara: \(error.localizedDescription)"; return
        }
        sesion.commitConfiguration()
        dispositivo = d; nombre = d.localizedName
        CUADROS.estado = "recibiendo"
        log("\(d.localizedName) en http://127.0.0.1:\(PUERTO)/")
        // Los fps se fijan DESPUÉS de arrancar: startRunning vuelve a aplicar el preset de la sesión (30 fps).
        cola.async {
            if !self.sesion.isRunning { self.sesion.startRunning() }
            DispatchQueue.main.async { if let e = self.aplicar(AJUSTES) { log(e) } }
        }
    }

    /// La cámara se fue: se suelta para poder volver a abrirla cuando reaparezca (el Timer de 3 s la busca).
    func desconectar() {
        guard dispositivo != nil else { return }
        sesion.beginConfiguration()
        for i in sesion.inputs { sesion.removeInput(i) }
        sesion.commitConfiguration()
        dispositivo = nil
        CUADROS.estado = "esperando iPhone (se desconectó)"
        log("se desconectó la cámara")
    }

    /// Cierre del programa: detiene la captura y suelta el iPhone. Si el proceso termina con la captura abierta, macOS
    /// puede dejar de ofrecer la pantalla del iPhone hasta reconectar el cable. `listo` en la cola principal.
    func soltar(_ listo: @escaping () -> Void) {
        cola.async {   // misma cola que startRunning: nunca se cruzan
            if self.sesion.isRunning { self.sesion.stopRunning() }
            DispatchQueue.main.async {
                self.sesion.beginConfiguration()
                for i in self.sesion.inputs { self.sesion.removeInput(i) }
                self.sesion.commitConfiguration()
                listo()
            }
        }
    }

    private func soporta(_ f: AVCaptureDevice.Format, _ fps: Int) -> Bool {
        f.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= Double(fps) + 0.01 && $0.maxFrameRate >= Double(fps) - 0.01 }
    }
    private static func tam(_ f: AVCaptureDevice.Format) -> String {
        let x = CMVideoFormatDescriptionGetDimensions(f.formatDescription); return "\(x.width)x\(x.height)"
    }
    /// Lo que ofrece el menú según esta cámara: resoluciones desde 1280 de ancho y los fps que alguna permite.
    func opciones() -> [String: Any] {
        let fs = dispositivo?.formats ?? []
        var res: [String] = []
        for f in fs where CMVideoFormatDescriptionGetDimensions(f.formatDescription).width >= 1280 {
            let t = Camara.tam(f); if !res.contains(t) { res.append(t) }
        }
        let fps = Ajustes.fpsValidos.filter { v in fs.contains { soporta($0, v) } }
        return ["resoluciones": res, "fps": fps.isEmpty ? Ajustes.fpsValidos : fps, "codecs": Ajustes.codecs,
                "mbps": ["min": 4, "max": 60], "vista": ["min": 60, "max": 95]]
    }
    func resoluciones() -> [String] { opciones()["resoluciones"] as? [String] ?? [] }

    /// Pone resolución, fps, calidad de la vista y lo de la grabación. Fuera de begin/commitConfiguration: si no, el
    /// preset de la sesión vuelve a poner 30 fps (lo comprobamos en iPhoneCam). Sin cámara sólo los guarda.
    func aplicar(_ a: Ajustes) -> String? {
        AJUSTES = a
        cola.async { self.grabador.ajustes = a; self.jpeg.ponerCalidad(Double(a.vista) / 100) }
        guard let d = dispositivo else { return nil }
        // La pantalla del iPhone no deja elegir formato ni fps: llega como la manda el teléfono.
        if esPantalla(d) { fpsActivo = a.fps; grabador.invalidar(); log("pantalla del iPhone: formato fijo del teléfono"); return nil }
        let ok = d.formats.filter { soporta($0, a.fps) }
        guard let f = ok.first(where: { Camara.tam($0) == a.resolucion }) ?? ok.filter({ Camara.tam($0) == "1920x1080" }).first ?? ok.last else {
            return "esta cámara no permite \(a.fps) fps"
        }
        do {
            try d.lockForConfiguration()
            if d.activeFormat != f { d.activeFormat = f }
            let dur = CMTime(value: 1, timescale: CMTimeScale(a.fps))
            d.activeVideoMinFrameDuration = dur; d.activeVideoMaxFrameDuration = dur
            d.unlockForConfiguration()
        } catch { return error.localizedDescription }
        fpsActivo = a.fps
        grabador.invalidar()                      // el próximo archivo se prepara con los ajustes nuevos
        log("formato \(Camara.tam(f)) a \(a.fps) fps · \(a.codec) \(a.mbps == 0 ? "auto" : "\(a.mbps) Mbps") · audio \(a.audio ? "sí" : "no") · vista \(a.vista)")
        return nil
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        if output === audioOut { grabador.audio(sb); return }
        grabador.video(sb)
        guard let pb = CMSampleBufferGetImageBuffer(sb) else { return }
        let t0 = ahora()
        CUADROS.ancho = CVPixelBufferGetWidth(pb); CUADROS.alto = CVPixelBufferGetHeight(pb)
        jpeg.codificar(pb, pts: CMSampleBufferGetPresentationTimeStamp(sb)) { d in CUADROS.poner(d, ms: (ahora() - t0) * 1000) }
    }
}
let CAMARA = Camara()

// MARK: - HTTP (sólo 127.0.0.1)

struct Pedido {
    var metodo = "", ruta = "", consulta: [String: String] = [:], encabezados: [String: String] = [:], cuerpo = Data()
    var repetidos = Set<String>()                 // encabezados que llegaron más de una vez
}

final class Conexion {
    let c: NWConnection
    init(_ c: NWConnection) { self.c = c }

    func leer(_ listo: @escaping (Pedido?) -> Void) {
        var buf = Data()
        func paso() {
            c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { d, _, fin, err in
                if let d { buf.append(d) }
                if let r = buf.range(of: Data("\r\n\r\n".utf8)) {
                    guard var p = Conexion.cabecera(buf.subdata(in: 0..<r.lowerBound)) else { listo(nil); return }
                    let largo = Int(p.encabezados["content-length"] ?? "0") ?? 0
                    if largo > 65536 { listo(nil); return }
                    let resto = buf.subdata(in: r.upperBound..<buf.count)
                    if resto.count >= largo { p.cuerpo = resto.prefix(largo); listo(p); return }
                    if fin || err != nil { listo(nil); return }
                    paso(); return
                }
                if buf.count > 16384 || fin || err != nil { listo(nil); return }
                paso()
            }
        }
        paso()
    }

    static func cabecera(_ d: Data) -> Pedido? {
        guard let t = String(data: d, encoding: .utf8) else { return nil }
        var lineas = t.components(separatedBy: "\r\n")
        let primera = lineas.removeFirst().split(separator: " ")
        guard primera.count >= 2 else { return nil }
        var p = Pedido(); p.metodo = String(primera[0])
        let u = URLComponents(string: "http://x" + primera[1])
        p.ruta = u?.path ?? "/"
        for q in u?.queryItems ?? [] { p.consulta[q.name] = q.value ?? "" }
        for l in lineas {
            guard let i = l.firstIndex(of: ":") else { continue }
            let k = l[..<i].lowercased()
            if p.encabezados[k] != nil { p.repetidos.insert(k) }
            p.encabezados[k] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
        }
        return p
    }

    func responder(_ codigo: Int, _ texto: String, tipo: String = "text/plain", cuerpo: Data = Data(), extra: [String: String] = [:]) {
        var h = "HTTP/1.1 \(codigo) \(texto)\r\nContent-Type: \(tipo)\r\nContent-Length: \(cuerpo.count)\r\nConnection: close\r\n"
        for (k, v) in extra { h += "\(k): \(v)\r\n" }
        var d = Data((h + "\r\n").utf8); d.append(cuerpo)
        c.send(content: d, completion: .contentProcessed { _ in self.c.cancel() })
    }
    func json(_ obj: Any, _ codigo: Int = 200) {
        let d = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        responder(codigo, codigo == 200 ? "OK" : "Error", tipo: "application/json", cuerpo: d)
    }

    /// Envía y espera a que el cliente lo tome; false si se atrasa más de `limite` segundos o se cortó.
    func enviarEsperando(_ d: Data, limite: Double) -> Bool {
        let s = DispatchSemaphore(value: 0); var ok = false
        c.send(content: d, completion: .contentProcessed { e in ok = e == nil; s.signal() })
        return s.wait(timeout: .now() + limite) == .success && ok
    }
}

let PAGINA = Data("""
<!doctype html><html><body style="margin:0;background:#000;overflow:hidden">
<img id="v" src="/stream.mjpg" style="width:100vw;height:100vh;object-fit:contain">
<script>const v=document.getElementById('v');v.onerror=()=>setTimeout(()=>v.src='/stream.mjpg?t='+Date.now(),300);</script></body></html>
""".utf8)

func estadoJSON() -> [String: Any] {
    let foto = CUADROS.vigente() != nil
    let (p50, p95) = CUADROS.percentiles()
    let grab = CAMARA.grabador.grabando
    return ["conectado": foto, "grabando": grab && foto, "fps": foto ? CUADROS.fps : 0,
            "estado": foto ? "recibiendo" : CUADROS.estado,
            "zoom": 1.0, "zoom_normal": 1.0, "gran_angular": false, "codec": "mjpeg", "codec_preferido": "mjpeg",
            "fallo_video": NSNull(), "capacidades": [String](), "telemetria": [String: Any](),
            "usb_MB_s": 0, "usb_fps": 0, "bytes_usb": 0, "cuadros_usb": 0,
            "procesado_p50_ms": p50.map { $0 as Any } ?? NSNull(), "procesado_p95_ms": p95.map { $0 as Any } ?? NSNull(), "latencia_extremo_ms": NSNull(),
            // propio de la cámara nativa
            "nativa": true, "dispositivo": CAMARA.nombre, "ancho": CUADROS.ancho, "alto": CUADROS.alto,
            "fps_config": CAMARA.fpsActivo, "graba_en": "Mac", "carpeta": CARPETA.path, "ajustes": AJUSTES.dict]
}

func stream(_ k: Conexion, _ p: Pedido) {
    let espera = min(10, max(0.75, Double(p.consulta["espera"] ?? "") ?? 0.75))
    let cab = "HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=cuadro\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    Thread.detachNewThread {
        guard k.enviarEsperando(Data(cab.utf8), limite: 5) else { k.c.cancel(); return }
        var visto = -1
        while true {
            let (jpeg, n, hora) = CUADROS.esperar(distinto: visto, segundos: 5)
            guard let jpeg else { break }                 // cámara cortada: el cliente se reconecta
            visto = n
            var parte = Data(String(format: "--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\nX-Cuadro-N: %d\r\nX-Cuadro-Monotonic: %.9f\r\nX-Zoom: 1.0000\r\nX-Zoom-Normal: 1.0000\r\nX-Secuencia-iPhone: -1\r\n\r\n",
                                    jpeg.count, n, hora).utf8)
            parte.append(jpeg); parte.append(Data("\r\n".utf8))
            // Siempre el último cuadro: si el cliente se atrasa, los intermedios se saltan; si se atrasa más
            // que `espera`, se corta (no se puede retirar un JPEG a medias de TCP).
            if !k.enviarEsperando(parte, limite: espera) { break }
        }
        k.c.cancel()
    }
}

func descargar(_ k: Conexion, _ id: String, _ p: Pedido) {
    guard let (ruta, total) = GRABACIONES.ruta(id), let fh = FileHandle(forReadingAtPath: ruta) else { k.json(["ok": false, "error": "no existe"], 404); return }
    var desde: Int64 = 0, hasta: Int64 = total - 1
    if let r = p.encabezados["range"], r.hasPrefix("bytes=") {
        let partes = r.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
        desde = Int64(partes.first ?? "") ?? 0
        if partes.count > 1, let h = Int64(partes[1]) { hasta = h }
    }
    hasta = min(hasta, total - 1, desde + (4 << 20) - 1)                 // bloques de hasta 4 MiB
    guard desde >= 0, desde <= hasta else { k.responder(416, "Range Not Satisfiable", extra: ["Content-Range": "bytes */\(total)"]); return }
    do {
        try fh.seek(toOffset: UInt64(desde))
        let d = try fh.read(upToCount: Int(hasta - desde + 1)) ?? Data()
        try? fh.close()
        k.responder(206, "Partial Content", tipo: "application/octet-stream", cuerpo: d,
                    extra: ["Content-Range": "bytes \(desde)-\(desde + Int64(d.count) - 1)/\(total)", "Accept-Ranges": "bytes"])
    } catch { k.json(["ok": false, "error": error.localizedDescription], 500) }
}

// MARK: - Seguridad local (la misma política que apps/seguridad-local.mjs y apps/seguridad_local.py)
// Credencial compartida en ~/.cerritos/control-token (o CERRITOS_CONTROL_TOKEN / CERRITOS_CONTROL_TOKEN_FILE).
// OBS lee el video sin credencial; las órdenes (POST) piden "Authorization: Bearer <token>" o la cookie cerritos_control.

func tokenControl() -> String? {
    let env = ProcessInfo.processInfo.environment
    let valido: (String) -> Bool = { $0.range(of: "^[A-Za-z0-9_-]{32,256}$", options: .regularExpression) != nil }
    if let t = env["CERRITOS_CONTROL_TOKEN"], !t.isEmpty { return valido(t) ? t : nil }
    let archivo = URL(fileURLWithPath: env["CERRITOS_CONTROL_TOKEN_FILE"] ?? (NSHomeDirectory() + "/.cerritos/control-token"))
    let fm = FileManager.default
    if !fm.fileExists(atPath: archivo.path) {
        // Igual que los otros: se escribe aparte y se publica con un enlace, sin pisar la de otro proceso.
        try? fm.createDirectory(at: archivo.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        var b = [UInt8](repeating: 0, count: 32); _ = SecRandomCopyBytes(kSecRandomDefault, 32, &b)
        let temporal = archivo.path + "." + UUID().uuidString.prefix(8)
        if fm.createFile(atPath: temporal, contents: Data(b.map { String(format: "%02x", $0) }.joined().utf8), attributes: [.posixPermissions: 0o600]) {
            _ = link(temporal, archivo.path); unlink(temporal)
        }
    }
    guard let t = try? String(contentsOf: archivo, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines), valido(t) else { return nil }
    return t
}
let TOKEN = tokenControl()
if TOKEN == nil { log("sin credencial de control (~/.cerritos/control-token): se rechazan todas las órdenes") }

/// Compara sin cortar en el primer carácter distinto (como timingSafeEqual).
func igual(_ a: String, _ b: String) -> Bool {
    let x = Array(a.utf8), y = Array(b.utf8)
    guard x.count == y.count else { return false }
    return zip(x, y).reduce(0) { $0 | ($1.0 ^ $1.1) } == 0
}
/// 200 si se atiende, si no el código de rechazo.
func validar(_ p: Pedido) -> Int {
    if !p.repetidos.isDisjoint(with: ["host", "origin", "authorization"]) { return 403 }
    guard let host = p.encabezados["host"], ["127.0.0.1:\(PUERTO)", "localhost:\(PUERTO)"].contains(host) else { return 403 }
    if let o = p.encabezados["origin"] {
        let ok: [String] = [Int(PUERTO), 8099, 8095, 8096].flatMap { n -> [String] in ["http://127.0.0.1:\(n)", "http://localhost:\(n)"] }
        if !ok.contains(o) { return 403 }
    }
    if p.encabezados["sec-fetch-site"] == "cross-site" { return 403 }
    guard p.metodo == "GET" || p.metodo == "POST" else { return 405 }
    if p.metodo == "GET" && !p.ruta.hasPrefix("/gimbal/") { return 200 }
    guard let t = TOKEN else { return 403 }
    if let a = p.encabezados["authorization"] { return igual(a, "Bearer " + t) ? 200 : 403 }
    let cookies = (p.encabezados["cookie"] ?? "").split(separator: ";").map { $0.trimmingCharacters(in: .whitespaces) }
    return cookies.contains { igual($0, "cerritos_control=" + t) } ? 200 : 403
}

func atender(_ k: Conexion, _ p: Pedido) {
    let v = validar(p)
    if v != 200 { k.responder(v, v == 405 ? "Method Not Allowed" : "Forbidden"); return }
    let propio = p.encabezados["x-cerritos"] == "1"
    let cuerpo = (try? JSONSerialization.jsonObject(with: p.cuerpo)) as? [String: Any] ?? [:]
    switch (p.metodo, p.ruta) {
    case ("GET", "/estado"): k.json(estadoJSON())
    case ("GET", "/gimbal/estado"): k.json(["salida": NSNull(), "error": "cámara nativa sin gimbal"])
    case ("GET", "/foto.jpg"):
        if let j = CUADROS.vigente() { k.responder(200, "OK", tipo: "image/jpeg", cuerpo: j) } else { k.responder(503, CUADROS.estado) }
    case ("GET", "/stream.mjpg"): stream(k, p)
    case ("GET", "/grabaciones"): k.json(GRABACIONES.anuncios())
    case ("GET", let r) where r.hasPrefix("/grabaciones/"): descargar(k, String(r.dropFirst(13)), p)
    case ("POST", let r) where r.hasPrefix("/grabaciones/") && r.hasSuffix("/copiado"):
        guard propio else { k.responder(403, "Forbidden"); return }
        let id = String(r.dropFirst(13).dropLast(8))
        if (cuerpo["completo"] as? Bool) == true && (cuerpo["verificado"] as? Bool) == true { _ = GRABACIONES.copiado(id) }
        k.json(["ok": true])
    case ("POST", "/contexto"):
        guard propio else { k.responder(403, "Forbidden"); return }
        GRABACIONES.ponerContexto(cuerpo, grabando: CAMARA.grabador.grabando)
        k.json(["ok": true])
    case ("POST", "/grabar"), ("POST", "/detener"):
        guard propio else { k.responder(403, "Forbidden"); return }
        guard CUADROS.vigente() != nil else { k.json(["ok": false, "error": "la cámara no está enviando imagen"], 409); return }
        let orden = String(p.ruta.dropFirst())
        if orden == "grabar" {
            if !CAMARA.grabador.grabando { CAMARA.grabador.empezar(GRABACIONES.nuevoTramo(carpeta: CARPETA)) }
        } else if CAMARA.grabador.grabando {
            CAMARA.grabador.detener { url, err, ini, fin in
                if let url { GRABACIONES.cerrado(url, inicio: ini, fin: fin); log("grabación cerrada: \(url.lastPathComponent)") }
                else if let err { log("grabación: \(err)") }
            }
        }
        k.json(["ok": true, "orden": orden])
    case ("GET", "/ajustes"):
        DispatchQueue.main.async {
            k.json(["ajustes": AJUSTES.dict, "opciones": CAMARA.opciones(), "grabando": CAMARA.grabador.grabando,
                    "activo": ["ancho": CUADROS.ancho, "alto": CUADROS.alto, "fps": CUADROS.fps], "dispositivo": CAMARA.nombre])
        }
    case ("POST", "/ajustes"), ("POST", "/fps"):
        guard propio else { k.responder(403, "Forbidden"); return }
        if p.ruta == "/fps", ![30, 60].contains(cuerpo["fps"] as? Int ?? 0) { k.json(["ok": false, "error": "fps debe ser 30 o 60"], 400); return }
        DispatchQueue.main.async {
            var n = AJUSTES
            if let e = n.mezclar(cuerpo, resoluciones: CAMARA.resoluciones()) { k.json(["ok": false, "error": e], 400); return }
            // Mientras graba sólo se puede tocar la calidad de la vista (el archivo no puede cambiar a medias).
            var sinVista = n; sinVista.vista = AJUSTES.vista
            if CAMARA.grabador.grabando && sinVista != AJUSTES {
                k.json(["ok": false, "error": "Detén la grabación para cambiar resolución, fps, Mbps, códec o audio."], 409); return
            }
            if let e = CAMARA.aplicar(n) { k.json(["ok": false, "error": e], 409); return }
            guardarAjustes()
            k.json(["ok": true, "orden": String(p.ruta.dropFirst()), "ajustes": AJUSTES.dict])
        }
    case ("POST", "/zoom"), ("POST", "/calidad"), ("POST", "/video"), ("POST", "/bitrate"):   // macOS no da zoom a esta cámara
        guard propio else { k.responder(403, "Forbidden"); return }
        k.json(["ok": false, "error": "no disponible en la cámara nativa"], 409)
    case ("POST", "/gimbal/detener"), ("POST", "/gimbal/reanudar"):
        k.json(["ok": false, "error": "receptor sin --gimbal"], 409)
    case ("POST", _): k.responder(403, "Forbidden")
    default: k.responder(200, "OK", tipo: "text/html", cuerpo: PAGINA)
    }
}

let params = NWParameters.tcp
params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: PUERTO)!)
params.allowLocalEndpointReuse = true
let servidor: NWListener
do { servidor = try NWListener(using: params) } catch { log("no se pudo abrir el puerto \(PUERTO): \(error)"); exit(1) }
servidor.newConnectionHandler = { c in
    let k = Conexion(c)
    c.start(queue: DispatchQueue.global(qos: .userInitiated))
    k.leer { p in if let p { atender(k, p) } else { c.cancel() } }
}
servidor.stateUpdateHandler = { s in if case .failed(let e) = s { log("servidor: \(e)"); exit(1) } }
servidor.start(queue: DispatchQueue(label: "http"))

// MARK: - Arranque, permisos y cierre ordenado

func terminar() {
    if cerrando { return }; cerrando = true
    // Pase lo que pase se sale: 8 s si hay que terminar de guardar, 2 s si sólo hay que soltar la cámara.
    let grabando = CAMARA.grabador.grabando
    DispatchQueue.global().asyncAfter(deadline: .now() + (grabando ? 8 : 2)) { exit(0) }
    guard grabando else { CAMARA.soltar { exit(0) }; return }
    log("cerrando: se termina de guardar la grabación")
    CAMARA.grabador.detener { url, _, ini, fin in
        if let url { GRABACIONES.cerrado(url, inicio: ini, fin: fin) }
        CAMARA.soltar { DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { exit(0) } }
    }
}
for s in [SIGTERM, SIGINT] {
    signal(s, SIG_IGN)
    let fuente = DispatchSource.makeSignalSource(signal: s, queue: .main)
    fuente.setEventHandler { terminar() }
    fuente.resume()
    _ = Unmanaged.passRetained(fuente)
}
// Si Cerritos se cierra de golpe, este proceso no queda colgado.
let padre = getppid()
Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in if getppid() != padre { terminar() } }

AVCaptureDevice.requestAccess(for: .video) { ok in
    if !ok { CUADROS.estado = "sin permiso de cámara (Ajustes del Sistema > Privacidad y seguridad > Cámara)"; log(CUADROS.estado) }
    AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { CAMARA.arrancar() } }
}
RunLoop.main.run()   // también atiende la cola principal (y los Timer, que dispatchMain no corre)
