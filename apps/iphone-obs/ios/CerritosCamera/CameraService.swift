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
    @Published var captureInfo = "1080p60 HEVC · 4K apagado"
    @Published var usbInfo = "USB: esperando cuadros"
    private let videoEncoder = USBVideoEncoder()
    private var usbCodec: UInt8 = 0
    private var encoding = false
    private var videoFailures = 0
    private var encodingSince = 0.0
    private var generation = 0
    private var effectiveQuality = 0.90
    private var metricStart = ProcessInfo.processInfo.systemUptime
    private var captured = 0, sent = 0, sentBytes = 0
    private var captureFPS = 0.0, sentFPS = 0.0, megabytes = 0.0, ackMS = 0.0
    private var lastAdjustment = ProcessInfo.processInfo.systemUptime
    private let queue = DispatchQueue(label: "cl.cerritos.camera")
    private let context = CIContext()
    private var listener: NWListener?
    private var peer: NWConnection?
    private var configured = false
    private var running = false
    private var sequence: UInt32 = 0
    private var awaitingACK: [(sequence: UInt32, sent: Double)] = []
    private let flightWindow = 3
    private var camera: AVCaptureDevice?
    private var requestedFPS: Double?
    private var dualWide = false
    private var normalZoom: CGFloat = 1
    private var lastFrameTime = -Double.infinity
    private var ackTimeout: DispatchWorkItem?
    private var output: AVCaptureVideoDataOutput?
    private let recorder = LocalRecorder()
    private let motion = CMMotionManager()
    private var orientation: AVCaptureVideoOrientation = .landscapeRight
    private var captureProfile = RecordingProfile(width: 1920, height: 1080, fps: 60)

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
    /// Configurable desde Ajustes de la app (UserDefaults); sin cola si el enlace no alcanza.
    private var targetFPS: Double { requestedFPS ?? (UserDefaults.standard.double(forKey: "targetFPS") == 30 ? 30 : 60) }
    private var preset = "720p"
    private func configure() throws {
        if configured { return }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        // 1080p para transmitir; si este iPhone no puede, 720p.
        if session.canSetSessionPreset(.hd1920x1080) { session.sessionPreset = .hd1920x1080; preset = "1080p" }
        else if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720; preset = "720p" }
        else { throw CameraError.unsupported }
        guard let device = AVCaptureDevice.default(.builtInDualWideCamera, for: .video, position: .back)
            ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else { throw CameraError.noCamera }
        camera = device
        dualWide = device.deviceType == .builtInDualWideCamera
        normalZoom = dualWide ? 2 : 1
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
        try configureRecordingFormat()
        if (try? device.lockForConfiguration()) != nil {
            device.videoZoomFactor = max(device.minAvailableVideoZoomFactor, min(normalZoom, device.maxAvailableVideoZoomFactor))
            device.unlockForConfiguration()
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
    /// Llamar dentro de beginConfiguration. Se elige HD60 antes de cualquier respaldo; 4K solo con permiso en Ajustes.
    private func configureRecordingFormat() throws {
        guard let device = camera else { throw CameraError.noCamera }
        for profile in RecordingProfile.requested() {
            guard let format = device.formats.first(where: { f in
                let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
                return Int(d.width) == profile.width && Int(d.height) == profile.height && f.videoSupportedFrameRateRanges.contains {
                    $0.minFrameRate <= Double(profile.fps) && $0.maxFrameRate >= Double(profile.fps)
                }
            }) else { continue }
            guard session.canSetSessionPreset(.inputPriority) else { throw CameraError.unsupported }
            session.sessionPreset = .inputPriority
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            device.activeFormat = format
            let duration = CMTime(value: 1, timescale: CMTimeScale(profile.fps))
            device.activeVideoMinFrameDuration = duration
            device.activeVideoMaxFrameDuration = duration
            captureProfile = profile
            preset = "\(profile.height)p"
            DispatchQueue.main.async { [weak self] in
                self?.captureInfo = "\(profile.label) · \(profile.bitrate / 1_000_000) Mbit/s"
            }
            return
        }
        throw CameraError.unsupported
    }
    func applyRecordingSettings() {
        queue.async {
            guard self.configured, !self.recorder.isRecording else { return }
            let resume = self.session.isRunning
            if resume { self.session.stopRunning() }
            self.session.beginConfiguration()
            do { try self.configureRecordingFormat() }
            catch { self.message("No se pudo cambiar calidad: \(error.localizedDescription)") }
            // Cambiar activeFormat puede devolver el zoom a 1 (gran angular 0.5x en dual-wide): volver al normal.
            if let device = self.camera, (try? device.lockForConfiguration()) != nil {
                device.videoZoomFactor = max(device.minAvailableVideoZoomFactor, min(self.normalZoom, device.maxAvailableVideoZoomFactor))
                device.unlockForConfiguration()
            }
            self.session.commitConfiguration()
            if resume { self.session.startRunning() }
        }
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
        generation += 1
        encoding = false
        usbCodec = 0
        videoFailures = 0
        videoEncoder.close()
        captured = 0; sent = 0; sentBytes = 0
        captureFPS = 0; sentFPS = 0; megabytes = 0; ackMS = 0
        metricStart = ProcessInfo.processInfo.systemUptime
        lastFrameTime = -Double.infinity
        let connection = peer
        peer = nil
        awaitingACK.removeAll()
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
                if valor == CameraWire.commandZoom || valor == CameraWire.commandFPS ||
                    valor == CameraWire.commandVideo || valor == CameraWire.commandQuality || valor == CameraWire.commandBitrate {
                    self.receiveCommand(connection, command: valor!, partial: Data())
                    return
                }
                if valor == CameraWire.commandRecord || valor == CameraWire.commandStop {
                    if valor == CameraWire.commandRecord, !self.recorder.isRecording { self.startRecording() }
                    if valor == CameraWire.commandStop, self.recorder.isRecording { self.finishRecording() }
                    self.receiveACK(connection, partial: Data())
                    return
                }
                guard valor == self.awaitingACK.first?.sequence else { self.disconnect(); return }
                self.ackMS = (ProcessInfo.processInfo.systemUptime - self.awaitingACK[0].sent) * 1000
                self.awaitingACK.removeFirst()
                self.armACKTimeout()
                self.receiveACK(connection, partial: Data())
            } else { self.receiveACK(connection, partial: collected) }
        }
    }
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        // Grabación local: TODOS los cuadros de la cámara (60 fps), aunque no haya PC conectado.
        if recorder.isRecording { recorder.append(sampleBuffer) }
        let now = ProcessInfo.processInfo.systemUptime
        captured += 1
        updateUSBMetrics(now)
        // VideoToolbox sin responder 1 s: no quedar mudo esperando, volver a JPEG.
        if encoding, now - encodingSince > 1 { fallbackVideo() }
        guard running, let peer, case .ready = peer.state, awaitingACK.count < flightWindow, !encoding,
              let pixel = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        // margen de 2 ms: con la cámara a 30 fps, un cuadro que llega un poco antes no se salta
        guard now - lastFrameTime >= 1.0 / targetFPS - 0.002 else { return }
        lastFrameTime = now
        if usbCodec != 0 {
            let codec = usbCodec, epoch = generation
            let flags = CameraWire.flags(recording: recorder.isRecording, dualWide: dualWide,
                                         zoom: Double(camera?.videoZoomFactor ?? 1))
            encoding = true
            encodingSince = now
            do {
                try videoEncoder.encode(pixel, codec: codec, bitrate: CameraWire.bitrate(), fps: Int(targetFPS), time: now) {
                    [weak self, weak peer] payload, key, width, height in
                    guard let self else { return }
                    self.queue.async {
                        guard let peer, self.peer === peer, self.generation == epoch else { return }
                        self.encoding = false
                        guard let payload else {
                            // Un cuadro descartado por VideoToolbox no corta el video: el siguiente sale clave.
                            // Solo varios fallos seguidos vuelven a JPEG.
                            self.videoFailures += 1
                            self.videoEncoder.requestKeyFrame()
                            if self.videoFailures >= 5 { self.fallbackVideo() }
                            return
                        }
                        self.videoFailures = 0
                        let n = self.nextSequence()
                        guard let packet = CameraWire.videoPacket(payload: payload, sequence: n,
                            uptimeNS: UInt64(now * 1_000_000_000), flags: flags, codec: codec, key: key,
                            width: width, height: height, thermal: self.thermalCode, quality: self.effectiveQuality,
                            bitrate: CameraWire.bitrate(), captureFPS: self.captureFPS, sentFPS: self.sentFPS, ackMS: self.ackMS) else {
                            self.fallbackVideo(); return
                        }
                        self.sendUSB(packet, sequence: n, peer: peer)
                    }
                }
            } catch { encoding = false; fallbackVideo() }
            return
        }
        autoreleasepool {
            let original = CIImage(cvPixelBuffer: pixel)
            // Aunque se active 4K local, USB/OBS sigue como maximo en 1080p, sin alterar el cuadro del grabador.
            let scale = min(CGFloat(1), CGFloat(1920) / max(original.extent.width, original.extent.height))
            let image = scale < 1 ? original.transformed(by: CGAffineTransform(scaleX: scale, y: scale)) : original
            effectiveQuality = min(effectiveQuality, CameraWire.jpegQuality())
            let options: [CIImageRepresentationOption: Any] = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): effectiveQuality]
            guard let jpeg = context.jpegRepresentation(of: image, colorSpace: CGColorSpaceCreateDeviceRGB(), options: options) else { return }
            let n = nextSequence()
            let advertised = CameraWire.advertise(jpeg: jpeg, metrics: ["codecs": ["h264", "hevc"],
                "termico": thermalCode, "calidad": effectiveQuality, "captura_fps": captureFPS,
                "envio_fps": sentFPS, "usb_MB_s": megabytes, "ack_ms": ackMS])
            guard let packet = CameraWire.packet(jpeg: advertised, sequence: n, uptimeNS: UInt64(now * 1_000_000_000),
                                                flags: CameraWire.flags(recording: recorder.isRecording, dualWide: dualWide,
                                                    zoom: Double(camera?.videoZoomFactor ?? 1))) else { return }
            sendUSB(packet, sequence: n, peer: peer)
        }
    }
    private func nextSequence() -> UInt32 {
        sequence &+= 1
        if (CameraWire.commandRecord...CameraWire.commandBitrate).contains(sequence) { sequence = CameraWire.commandBitrate + 1 }
        return sequence
    }
    private func sendUSB(_ packet: Data, sequence: UInt32, peer: NWConnection) {
        awaitingACK.append((sequence: sequence, sent: ProcessInfo.processInfo.systemUptime))
        if awaitingACK.count == 1 { armACKTimeout() }
        peer.send(content: packet, completion: .contentProcessed { [weak self, weak peer] error in
            guard let self, let peer, self.peer === peer else { return }
            if error != nil { self.disconnect(); return }
            self.sent += 1; self.sentBytes += packet.count
            DispatchQueue.main.async { [weak self] in self?.framesSent += 1 }
        })
    }
    private func fallbackVideo() {
        generation += 1; encoding = false; usbCodec = 0; videoFailures = 0; videoEncoder.close()
        message("Video USB no disponible; usando JPEG de alta calidad")
    }
    private var thermalCode: UInt8 {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: return 0
        case .fair: return 1
        case .serious: return 2
        case .critical: return 3
        @unknown default: return 3
        }
    }
    private func updateUSBMetrics(_ now: Double) {
        let elapsed = now - metricStart
        guard elapsed >= 1 else { return }
        captureFPS = Double(captured) / elapsed; sentFPS = Double(sent) / elapsed
        megabytes = Double(sentBytes) / elapsed / 1_000_000
        captured = 0; sent = 0; sentBytes = 0; metricStart = now
        let ceiling = CameraWire.jpegQuality()
        if UserDefaults.standard.object(forKey: "usbAutoQuality") as? Bool == false { effectiveQuality = ceiling }
        else if now - lastAdjustment >= 5, usbCodec == 0, peer != nil {
            // Solo subir con margen y sin calor fuerte. La calidad elegida en Ajustes es el techo.
            // USB 2 (Lightning, usbmux) rinde ~30-35 MB/s: JPEG 0.90 a 60 c/s lo llena y la latencia se duplica
            // (ensayo simulado 02-11: 39 ms frente a 18 con 0.65), aunque los c/s parezcan bien. Dejar margen.
            let good = sentFPS >= min(targetFPS, captureFPS) * 0.95 && ackMS < 30 && megabytes < CameraWire.usbBudgetMBps && thermalCode < 2
            effectiveQuality = max(0.85, min(ceiling, effectiveQuality + (good ? 0.01 : -0.01)))
            lastAdjustment = now
        }
        let codec = usbCodec == 0 ? "JPEG" : (usbCodec == 1 ? "H.264" : "HEVC")
        let thermal = ["normal", "templado", "alto", "critico"][Int(thermalCode)]
        let text = String(format: "%@ · %.1f MB/s · %.1f/%.1f c/s · JPEG %.2f · ACK %.1f ms · %@",
                          codec, megabytes, sentFPS, captureFPS, effectiveQuality, ackMS, thermal)
        DispatchQueue.main.async { [weak self] in self?.usbInfo = text }
    }
    private func armACKTimeout() {
        ackTimeout?.cancel()
        ackTimeout = nil
        guard let first = awaitingACK.first else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.awaitingACK.first?.sequence == first.sequence else { return }
            self.disconnect()
        }
        ackTimeout = work
        queue.asyncAfter(deadline: .now() + max(0, 2 - (ProcessInfo.processInfo.systemUptime - first.sent)), execute: work)
    }
    private func receiveCommand(_ connection: NWConnection, command: UInt32, partial: Data) {
        let length = command == CameraWire.commandZoom ? 8 : 4
        connection.receive(minimumIncompleteLength: 1, maximumLength: length - partial.count) { [weak self, weak connection] data, _, complete, error in
            guard let self, let connection, self.peer === connection else { return }
            if complete || error != nil { self.disconnect(); return }
            var bytes = partial
            if let data { bytes.append(data) }
            guard bytes.count == length else { self.receiveCommand(connection, command: command, partial: bytes); return }
            let first = CameraWire.acknowledgement(Data(bytes.prefix(4)))!
            if command == CameraWire.commandVideo {
                if first <= 2 {
                    self.generation += 1; self.encoding = false; self.videoFailures = 0
                    self.videoEncoder.close(); self.usbCodec = UInt8(first)
                }
            } else if command == CameraWire.commandQuality {
                if (85...92).contains(first) {
                    UserDefaults.standard.set(Double(first) / 100, forKey: "usbJPEGQuality")
                    self.effectiveQuality = Double(first) / 100
                }
            } else if command == CameraWire.commandBitrate {
                if (15...25).contains(first) { UserDefaults.standard.set(Int(first), forKey: "usbBitrateMbps") }
            } else if command == CameraWire.commandFPS {
                if first == 30 || first == 60 { self.requestedFPS = Double(first) }
            } else {
                let factor = Float(bitPattern: first)
                let rate = Float(bitPattern: CameraWire.acknowledgement(Data(bytes.suffix(4)))!)
                if factor.isFinite, rate.isFinite, factor >= 1, factor <= 2, rate > 0, rate <= 10,
                   let device = self.camera, (try? device.lockForConfiguration()) != nil {
                    // Wide de respaldo no abre: se queda en 1x, sin zoom digital accidental.
                    let target = max(device.minAvailableVideoZoomFactor, min(CGFloat(factor), self.normalZoom, device.maxAvailableVideoZoomFactor))
                    device.ramp(toVideoZoomFactor: target, withRate: rate)
                    device.unlockForConfiguration()
                }
            }
            self.receiveACK(connection, partial: Data())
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
            try recorder.start(profile: captureProfile, horizontal: horizontal)
            publishRecording(true, "● Grabando en el iPhone · \(captureProfile.label)")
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
