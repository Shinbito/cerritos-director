import AVFoundation
import CoreImage
import ImageIO
import Foundation
import Network
import Combine
import CoreMotion

final class CameraService: NSObject, ObservableObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    let session = AVCaptureSession()
    @Published var status = "Conecta por USB y abre la fuente Cerritos iPhone USB en OBS"
    @Published var framesSent = 0
    @Published var recording = false
    @Published var recordingInfo = ""
    private let queue = DispatchQueue(label: "cl.cerritos.camera")
    private let context = CIContext()
    private var listener: NWListener?
    private var peer: NWConnection?
    private var configured = false
    private var running = false
    private var sequence: UInt32 = 0
    private var awaitingACK: UInt32?
    private var lastFrameTime = -Double.infinity
    private var ackTimeout: DispatchWorkItem?
    private var output: AVCaptureVideoDataOutput?
    private let recorder = LocalRecorder()
    private let motion = CMMotionManager()
    private var orientation: AVCaptureVideoOrientation = .landscapeRight
    private var cameraFPS = 30.0

    func start() {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] allowed in
            guard let self else { return }
            guard allowed else { self.message("Permite acceso a la cámara en Ajustes del iPhone"); return }
            self.queue.async { self.begin() }
        }
    }
    func stop() { queue.async { self.shutdown() } }
    private func message(_ text: String) {
        DispatchQueue.main.async { [weak self] in self?.status = text }
    }
    /// Cuadros por segundo enviados a OBS (y que lee el seguimiento del gimbal): 30 si el iPhone alcanza.
    private let targetFPS = 30.0
    private var preset = "720p"
    private func configure() throws {
        if configured { return }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        // 1080p para transmitir; si este iPhone no puede, 720p.
        if session.canSetSessionPreset(.hd1920x1080) { session.sessionPreset = .hd1920x1080; preset = "1080p" }
        else if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720; preset = "720p" }
        else { throw CameraError.unsupported }
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else { throw CameraError.noCamera }
        // Fútbol: enfoque, exposición y blanco continuos (la jugada cambia de distancia todo el tiempo).
        if (try? device.lockForConfiguration()) != nil {
            if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
            if device.isExposureModeSupported(.continuousAutoExposure) { device.exposureMode = .continuousAutoExposure }
            if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) { device.whiteBalanceMode = .continuousAutoWhiteBalance }
            device.unlockForConfiguration()
        }
        let input = try AVCaptureDeviceInput(device: device)
        guard session.canAddInput(input) else { throw CameraError.unsupported }
        session.addInput(input)
        // Cámara a 60 fps (para la grabación en el iPhone) si existe un formato 1080p de 60: elegir el formato fija la
        // sesión en "inputPriority". El envío a OBS sigue a targetFPS (30), saltándose cuadros.
        let formato60 = device.formats.first { f in
            let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            return d.width == 1920 && d.height == 1080 && f.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 60 }
        }
        if let formato60, (try? device.lockForConfiguration()) != nil {
            device.activeFormat = formato60
            device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 60)
            device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 60)
            device.unlockForConfiguration()
            cameraFPS = 60
            preset = "1080p"
        }
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        output.setSampleBufferDelegate(self, queue: queue)
        guard session.canAddOutput(output) else { session.removeInput(input); throw CameraError.unsupported }
        session.addOutput(output)
        self.output = output
        if let connection = output.connection(with: .video) {
            if connection.isVideoOrientationSupported { connection.videoOrientation = orientation }
            // Sin estabilización del iPhone: el gimbal ya estabiliza y la del iPhone agrega retraso al seguimiento.
            if connection.isVideoStabilizationSupported { connection.preferredVideoStabilizationMode = .off }
        }
        configured = true
    }
    private func begin() {
        guard !running else { return }
        do {
            try configure()
            let parameters = NWParameters.tcp
            // Solo loopback: el túnel USB termina aquí; no se anuncia en la red Wi-Fi.
            parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: CameraWire.port)!)
            let server = try NWListener(using: parameters)
            listener = server
            server.newConnectionHandler = { [weak self] connection in
                guard let self, self.peer == nil else { connection.cancel(); return }
                self.peer = connection
                connection.stateUpdateHandler = { [weak self, weak connection] state in
                    guard let self, let connection, self.peer === connection else { return }
                    switch state {
                    case .ready:
                        self.message("OBS conectado por USB · \(self.preset) · hasta \(Int(self.targetFPS)) fps")
                        self.receiveACK(connection, partial: Data())
                    case .failed, .cancelled: self.disconnect()
                    default: break
                    }
                }
                connection.start(queue: self.queue)
            }
            server.stateUpdateHandler = { [weak self] state in
                if case .failed(let error) = state {
                    self?.message("Error de enlace: \(error.localizedDescription)")
                    self?.shutdown()
                }
            }
            running = true
            server.start(queue: queue)
            session.startRunning()
            startOrientation()
            message("Cámara lista. Conecta USB, desbloquea y confía en el PC; selecciona el iPhone en OBS")
        } catch { message("No se pudo iniciar: \(error.localizedDescription)") }
    }
    private func disconnect() {
        let connection = peer
        peer = nil
        awaitingACK = nil
        ackTimeout?.cancel()
        ackTimeout = nil
        connection?.cancel()
        message("Esperando conexión de OBS por USB")
    }
    private func shutdown() {
        if recorder.isRecording { finishRecording() }  // la app se fue al fondo: cerrar bien el video
        motion.stopDeviceMotionUpdates()
        running = false
        disconnect()
        listener?.cancel()
        listener = nil
        if session.isRunning { session.stopRunning() }
    }
    private func receiveACK(_ connection: NWConnection, partial: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4 - partial.count) { [weak self, weak connection] data, _, complete, error in
            guard let self, let connection, self.peer === connection else { return }
            if complete || error != nil { self.disconnect(); return }
            var collected = partial
            if let data { collected.append(data) }
            if collected.count == 4 {
                // órdenes del PC (panel de grabación): no son ACK, no tocan el cuadro pendiente
                let valor = CameraWire.acknowledgement(collected)
                if valor == CameraWire.commandRecord || valor == CameraWire.commandStop {
                    if valor == CameraWire.commandRecord, !self.recorder.isRecording { self.startRecording() }
                    if valor == CameraWire.commandStop, self.recorder.isRecording { self.finishRecording() }
                    self.receiveACK(connection, partial: Data())
                    return
                }
                guard valor == self.awaitingACK else { self.disconnect(); return }
                self.awaitingACK = nil
                self.ackTimeout?.cancel()
                self.ackTimeout = nil
                self.receiveACK(connection, partial: Data())
            } else { self.receiveACK(connection, partial: collected) }
        }
    }
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        // Grabación local: TODOS los cuadros de la cámara (60 fps), aunque no haya PC conectado.
        if recorder.isRecording { recorder.append(sampleBuffer) }
        guard running, let peer, case .ready = peer.state, awaitingACK == nil,
              let pixel = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let now = ProcessInfo.processInfo.systemUptime
        // margen de 2 ms: con la cámara a 30 fps, un cuadro que llega un poco antes no se salta
        guard now - lastFrameTime >= 1.0 / targetFPS - 0.002 else { return }
        lastFrameTime = now
        autoreleasepool {
            let image = CIImage(cvPixelBuffer: pixel)
            let options: [CIImageRepresentationOption: Any] = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.65]
            guard let jpeg = context.jpegRepresentation(of: image, colorSpace: CGColorSpaceCreateDeviceRGB(), options: options) else { return }
            sequence &+= 1
            guard let packet = CameraWire.packet(jpeg: jpeg, sequence: sequence, uptimeNS: UInt64(now * 1_000_000_000),
                                                flags: recorder.isRecording ? CameraWire.flagRecording : 0) else { return }
            awaitingACK = sequence
            let pendingSequence = sequence
            let work = DispatchWorkItem { [weak self] in
                guard let self, self.awaitingACK == pendingSequence else { return }
                self.disconnect()
            }
            ackTimeout = work
            queue.asyncAfter(deadline: .now() + 2, execute: work)
            peer.send(content: packet, completion: .contentProcessed { [weak self, weak peer] error in
                guard let self, let peer, self.peer === peer else { return }
                if error != nil { self.disconnect(); return }
                DispatchQueue.main.async { [weak self] in self?.framesSent += 1 }
            })
        }
    }
    // MARK: orientación automática
    /// Endereza la imagen según cómo está el iPhone (sensor de gravedad: funciona aunque el bloqueo de rotación esté
    /// activado). No cambia mientras graba, porque el video tiene un tamaño fijo.
    private func startOrientation() {
        guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 0.25
        let cola = OperationQueue()
        cola.underlyingQueue = queue
        motion.startDeviceMotionUpdates(to: cola) { [weak self] data, _ in
            guard let self, let g = data?.gravity, !self.recorder.isRecording else { return }
            var nueva: AVCaptureVideoOrientation?
            // UIDeviceOrientation.landscapeLeft (gravedad hacia -x) corresponde a AVCaptureVideoOrientation.landscapeRight
            if g.x < -0.6 { nueva = .landscapeRight }
            else if g.x > 0.6 { nueva = .landscapeLeft }
            else if g.y < -0.6 { nueva = .portrait }
            else if g.y > 0.6 { nueva = .portraitUpsideDown }
            guard let nueva, nueva != self.orientation,
                  let connection = self.output?.connection(with: .video), connection.isVideoOrientationSupported else { return }
            self.orientation = nueva
            connection.videoOrientation = nueva
        }
    }

    // MARK: grabación en el iPhone
    func toggleRecording() { queue.async { self.recorder.isRecording ? self.finishRecording() : self.startRecording() } }
    private func startRecording() {
        guard running else { message("Abre la cámara antes de grabar"); return }
        let horizontal = orientation == .landscapeLeft || orientation == .landscapeRight
        do {
            try recorder.start(width: horizontal ? 1920 : 1080, height: horizontal ? 1080 : 1920, fps: Int(cameraFPS))
            publishRecording(true, "● Grabando en el iPhone · 1080p \(Int(cameraFPS)) fps")
        } catch { publishRecording(false, "No se pudo grabar: \(error.localizedDescription)") }
    }
    private func finishRecording() {
        publishRecording(false, "Guardando video…")
        recorder.stop { [weak self] texto in self?.publishRecording(false, texto) }
    }
    private func publishRecording(_ grabando: Bool, _ texto: String) {
        DispatchQueue.main.async { [weak self] in self?.recording = grabando; self?.recordingInfo = texto }
    }
    private enum CameraError: LocalizedError {
        case noCamera, unsupported
        var errorDescription: String? {
            switch self {
            case .noCamera: return "No hay cámara trasera disponible"
            case .unsupported: return "Este dispositivo no admite la captura configurada"
            }
        }
    }
}
