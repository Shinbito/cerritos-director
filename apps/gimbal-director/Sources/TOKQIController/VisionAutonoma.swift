import AVFoundation
import AppKit
import Combine
import CoreImage
import CoreMedia
import CoreVideo
import Foundation

/// Caja para dibujar sobre la vista previa (0..1 del cuadro, y hacia abajo).
struct CajaVista: Identifiable {
    let id: Int
    let x1: Double, y1: Double, x2: Double, y2: Double
    let esPelota: Bool
    let confianza: Double
}

struct CamaraDisponible: Identifiable, Hashable {
    let id: String       // AVCaptureDevice.uniqueID
    let nombre: String
}

/// Video y detector del modo AUTÓNOMO de TOKQI Controller (como VivoServicio de Cerritos Cámara, sin UIKit):
/// - cámara: cualquier AVCaptureDevice del Mac (el iPhone por Continuity Camera, una capturadora USB o una webcam);
///   tiene que ser la cámara que va montada en el gimbal;
/// - detector: RF-DETR en CoreML (DetectorRFDETR de VivoDetector.swift, copiado del iPhone), Nano 2.0 o Medium,
///   a 5-15 cuadros analizados por segundo en su propia cola (no frena la pantalla);
/// - salida: pelotas y pies de los jugadores → BLEController → SeguidorSuave (GimbalSuave.swift) → MandoGimbal.
/// Los @Published se tocan solo en main; el detector solo en `colaDetector`; lo compartido entre colas, con `candado`.
final class VisionAutonoma: NSObject, ObservableObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    @Published private(set) var camaras: [CamaraDisponible] = []
    @Published var camaraID: String {
        didSet {
            guard camaraID != oldValue else { return }
            UserDefaults.standard.set(camaraID, forKey: "autonomoCamara")
            if encendida { configurarCaptura() }
        }
    }
    /// Detector elegido (se recuerda): Nano 2.0 (RFDETRNano) o Medium (RFDETRMedium).
    @Published var modelo: VivoModelo {
        didSet {
            guard modelo != oldValue else { return }
            UserDefaults.standard.set(Int(modelo.rawValue), forKey: "autonomoModelo")
            modeloListo = false
            estadoModelo = "Detector sin cargar"
            if detectando { cargarModelo() }
        }
    }
    /// Cuadros analizados por segundo (5..15, como el iPhone; el gimbal necesita unos 10).
    @Published var hz: Double {
        didSet {
            let v = Self.limitarHz(hz)
            if v != hz { hz = v }
            UserDefaults.standard.set(v, forKey: "autonomoHz")
            candado.lock(); intervalo = 1 / v; candado.unlock()
        }
    }
    @Published private(set) var encendida = false
    @Published private(set) var imagen: CGImage?
    @Published private(set) var cajas: [CajaVista] = []
    @Published private(set) var estadoCamara = "Cámara apagada"
    @Published private(set) var estadoModelo = "Detector sin cargar"
    @Published private(set) var modeloListo = false
    @Published private(set) var msDeteccion: Double?
    /// Cuadros analizados en el último segundo.
    @Published private(set) var detecciones = 0
    /// Hora (uptime) del último cuadro analizado por el detector. Solo main.
    private(set) var horaUltimoCuadro: Double?
    /// Se llama en main con cada cuadro analizado: pelotas (todas, con confianza), pies de jugadores y hora del cuadro.
    var alDetectar: (@MainActor ([(x: Double, y: Double, conf: Double)], [(x: Double, y: Double)], Double) -> Void)?
    /// Umbral de jugadores y de las cajas que se dibujan (el del iPhone por defecto).
    static let umbral = 0.5

    private let sesion = AVCaptureSession()
    private let salida = AVCaptureVideoDataOutput()
    private let colaCaptura = DispatchQueue(label: "cl.cerritos.tokqi.captura")
    private let colaDetector = DispatchQueue(label: "cl.cerritos.tokqi.detector", qos: .userInitiated)
    private let colaSesion = DispatchQueue(label: "cl.cerritos.tokqi.sesion")
    private let candado = NSLock()
    // con candado
    private var ocupado = false
    private var ultimaEntrega = -Double.infinity
    private var intervalo = 1.0 / 12
    private var detectarCola = false
    // solo colaDetector
    private var detector: DetectorRFDETR?
    private let contexto = CIContext(options: [.cacheIntermediates: false])
    // solo colaSesion
    private var salidaAgregada = false
    // solo main
    private var detectando = false
    private var cuenta = 0
    private var reloj: Timer?
    private var observadores: [NSObjectProtocol] = []

    static func limitarHz(_ v: Double) -> Double { v.isFinite ? max(5, min(15, v)) : 12 }
    static func nombre(_ m: VivoModelo) -> String { m == .nano ? "Nano 2.0" : "Medium" }

    override init() {
        let d = UserDefaults.standard
        camaraID = d.string(forKey: "autonomoCamara") ?? ""
        modelo = VivoModelo(rawValue: UInt8(clamping: d.integer(forKey: "autonomoModelo"))) ?? .nano
        hz = VisionAutonoma.limitarHz(d.object(forKey: "autonomoHz") as? Double ?? 12)
        super.init()
        intervalo = 1 / hz
        salida.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA)]
        salida.alwaysDiscardsLateVideoFrames = true
        salida.setSampleBufferDelegate(self, queue: colaCaptura)
        refrescarCamaras()
        let n = NotificationCenter.default
        // Nombres de las constantes AVCaptureDeviceWasConnected/DisconnectedNotification (iguales en todas las versiones).
        for nombre in ["AVCaptureDeviceWasConnectedNotification", "AVCaptureDeviceWasDisconnectedNotification"] {
            observadores.append(n.addObserver(forName: Notification.Name(nombre), object: nil, queue: .main) { [weak self] _ in
                self?.refrescarCamaras()
            })
        }
        let r = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.cadaSegundo() }
        RunLoop.main.add(r, forMode: .common)
        reloj = r
    }

    deinit {
        reloj?.invalidate()
        observadores.forEach { NotificationCenter.default.removeObserver($0) }
    }

    // MARK: cámaras
    /// Cámaras de video del Mac; primero las externas (iPhone por Continuity Camera, capturadoras), al final la integrada.
    static func dispositivos() -> [AVCaptureDevice] {
        var tipos: [AVCaptureDevice.DeviceType] = [.builtInWideAngleCamera]
        if #available(macOS 14.0, *) {
            tipos += [.continuityCamera, .external]
        } else {
            tipos.append(.externalUnknown)
        }
        let lista = AVCaptureDevice.DiscoverySession(deviceTypes: tipos, mediaType: .video, position: .unspecified).devices
        return lista.filter { $0.deviceType != .builtInWideAngleCamera } + lista.filter { $0.deviceType == .builtInWideAngleCamera }
    }

    func refrescarCamaras() {
        let lista = Self.dispositivos().map { CamaraDisponible(id: $0.uniqueID, nombre: $0.localizedName) }
        camaras = lista
        if !lista.contains(where: { $0.id == camaraID }), let primera = lista.first { camaraID = primera.id }
    }

    func encender() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configurarCaptura()
        case .notDetermined:
            estadoCamara = "Pidiendo permiso de cámara…"
            AVCaptureDevice.requestAccess(for: .video) { [weak self] permitido in
                DispatchQueue.main.async {
                    if permitido { self?.configurarCaptura() } else { self?.sinPermiso() }
                }
            }
        default:
            sinPermiso()
        }
    }

    func apagar() {
        encendida = false
        estadoCamara = "Cámara apagada"
        imagen = nil
        cajas = []
        horaUltimoCuadro = nil
        colaSesion.async { if self.sesion.isRunning { self.sesion.stopRunning() } }
    }

    private func sinPermiso() {
        encendida = false
        estadoCamara = "Sin permiso de cámara: Ajustes del Sistema → Privacidad y seguridad → Cámara → TOKQI Controller"
    }

    private func configurarCaptura() {
        let todas = Self.dispositivos()
        guard let dispositivo = todas.first(where: { $0.uniqueID == camaraID }) ?? todas.first else {
            encendida = false
            estadoCamara = "No hay cámaras: conecta el iPhone (Continuity Camera), una capturadora o una webcam"
            return
        }
        encendida = true
        let nombre = dispositivo.localizedName
        estadoCamara = "Abriendo \(nombre)…"
        colaSesion.async {
            let s = self.sesion
            var falla: String?
            s.beginConfiguration()
            for entrada in s.inputs { s.removeInput(entrada) }
            do {
                let entrada = try AVCaptureDeviceInput(device: dispositivo)
                if s.canAddInput(entrada) { s.addInput(entrada) } else { falla = "no se pudo usar \(nombre)" }
            } catch {
                falla = "\(nombre): \(error.localizedDescription)"
            }
            if !self.salidaAgregada, s.canAddOutput(self.salida) {
                s.addOutput(self.salida)
                self.salidaAgregada = true
            }
            if s.canSetSessionPreset(.hd1280x720) { s.sessionPreset = .hd1280x720 }
            else if s.canSetSessionPreset(.high) { s.sessionPreset = .high }
            s.commitConfiguration()
            if falla == nil, !s.isRunning { s.startRunning() }
            let problema = falla
            DispatchQueue.main.async {
                if let falla = problema {
                    self.encendida = false
                    self.estadoCamara = "Cámara: \(falla)"
                } else {
                    self.estadoCamara = "Cámara: \(nombre)"
                }
            }
        }
    }

    // MARK: detector
    /// Modo autónomo encendido/apagado (main): carga el modelo y enciende la cámara si hace falta.
    func usarDetector(_ v: Bool) {
        detectando = v
        candado.lock(); detectarCola = v; candado.unlock()
        if v {
            if !modeloListo { cargarModelo() }
            if !encendida { encender() }
        } else {
            cajas = []
            horaUltimoCuadro = nil
        }
    }

    private func cargarModelo() {
        let m = modelo
        modeloListo = false
        estadoModelo = "Cargando \(Self.nombre(m))…"
        colaDetector.async {
            self.detector = nil
            var listo = false
            let texto: String
            do {
                self.detector = try DetectorRFDETR(modelo: m)
                listo = true
                texto = "\(Self.nombre(m)) listo"
            } catch {
                texto = "Sin detector \(Self.nombre(m)): \(error.localizedDescription). El control manual funciona igual."
            }
            let cargado = listo
            DispatchQueue.main.async {
                guard self.modelo == m else { return }
                self.modeloListo = cargado
                self.estadoModelo = texto
            }
        }
    }

    // MARK: cuadros (colaCaptura → colaDetector)
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        let ahora = ProcessInfo.processInfo.systemUptime
        guard let pixel = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        candado.lock()
        let toca = !ocupado && ahora - ultimaEntrega >= intervalo - 0.005
        if toca { ocupado = true; ultimaEntrega = ahora }
        let detectar = detectarCola
        candado.unlock()
        guard toca else { return }
        colaDetector.async { self.procesar(pixel, t: ahora, detectar: detectar) }
    }

    private func procesar(_ pixel: CVPixelBuffer, t: Double, detectar: Bool) {
        defer { candado.lock(); ocupado = false; candado.unlock() }
        let cuadro = CIImage(cvPixelBuffer: pixel)
        let e = cuadro.extent
        guard e.width > 0, e.height > 0 else { return }
        // Vista previa chica (640 de ancho) del MISMO cuadro que ve el detector: las cajas calzan siempre.
        let escala = min(1, 640 / e.width)
        let chica = cuadro.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
            .transformed(by: CGAffineTransform(scaleX: escala, y: escala))
        let vista = contexto.createCGImage(chica, from: chica.extent)
        var encontradas: [CajaDetectada] = []
        var ms: Double?
        var falla: String?
        var analizado = false
        if detectar, let detector {
            let t0 = ProcessInfo.processInfo.systemUptime
            do {
                // Umbral bajo como en el iPhone: el seguidor decide con sus propias confianzas.
                encontradas = try detector.detectar(cuadro, umbral: max(0.1, Self.umbral * 0.5))
                analizado = true
            } catch {
                falla = "Detector: \(error.localizedDescription)"
            }
            ms = (ProcessInfo.processInfo.systemUptime - t0) * 1000
        }
        let paraSeguidor = ControlManual.paraSeguidor(encontradas, umbral: Self.umbral)
        let confPelota = ParametrosSuave().confMin
        var dibujo: [CajaVista] = []
        for (i, c) in encontradas.enumerated() {
            let pelota = c.clase.tipo == .balon
            let persona = c.clase.tipo == .jugador || c.clase.tipo == .arquero
            guard (pelota && c.confianza >= confPelota) || (persona && c.confianza >= Self.umbral) else { continue }
            dibujo.append(CajaVista(id: i, x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, esPelota: pelota, confianza: c.confianza))
        }
        let cajasVista = dibujo, msFinal = ms, fallaFinal = falla, fueAnalizado = analizado
        DispatchQueue.main.async {
            guard self.encendida else { return }
            self.imagen = vista
            guard self.detectando else { if !self.cajas.isEmpty { self.cajas = [] }; return }
            self.cajas = cajasVista
            if let msFinal { self.msDeteccion = msFinal }
            if let fallaFinal { self.estadoModelo = fallaFinal }
            guard fueAnalizado else { return }
            self.cuenta += 1
            self.horaUltimoCuadro = t
            if let aviso = self.alDetectar {
                Task { @MainActor in aviso(paraSeguidor.pelotas, paraSeguidor.pies, t) }
            }
        }
    }

    private func cadaSegundo() {
        detecciones = cuenta
        cuenta = 0
    }
}
