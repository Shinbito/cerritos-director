import AVFoundation
import Photos

/// Graba los cuadros originales en HEVC: por defecto 1080p60, 18 Mbit/s. 4K requiere activar Ajustes.
/// mientras la app sigue enviando la imagen por USB. Al detener, el video pasa a Fotos; si no hay permiso, queda en
/// la carpeta de la app (visible en la app Archivos > En mi iPhone > CerritosCamera).
/// Se usa solo desde la cola de la cámara (no es seguro llamarla desde otros hilos).
final class LocalRecorder {
    private var writer: AVAssetWriter?
    private var input: AVAssetWriterInput?
    private var started = false
    private var url: URL?
    private(set) var isRecording = false
    private(set) var startDate: Date?

    /// El perfil es el formato realmente elegido por la camara, incluido su respaldo a 30 fps/720p.
    func start(profile: RecordingProfile, horizontal: Bool) throws {
        guard !isRecording else { return }
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let name = "Cerritos-" + Self.stamp.string(from: Date()) + ".mp4"
        let file = folder.appendingPathComponent(name)
        let writer = try AVAssetWriter(outputURL: file, fileType: .mp4)
        let size = profile.dimensions(horizontal: horizontal)
        let settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.hevc,
            AVVideoWidthKey: size.width,
            AVVideoHeightKey: size.height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: profile.bitrate,
                AVVideoExpectedSourceFrameRateKey: profile.fps,
                AVVideoMaxKeyFrameIntervalKey: profile.fps * 2,
            ],
        ]
        guard writer.canApply(outputSettings: settings, forMediaType: .video) else { throw RecorderError.noHEVC }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else { throw RecorderError.cannotAdd }
        writer.add(input)
        guard writer.startWriting() else { throw writer.error ?? RecorderError.cannotStart }
        self.writer = writer
        self.input = input
        self.url = file
        started = false
        isRecording = true
        startDate = Date()
    }

    /// Agrega un cuadro. Si el codificador va atrasado se salta el cuadro (nunca bloquea la cámara ni el envío USB).
    func append(_ sampleBuffer: CMSampleBuffer) {
        guard isRecording, let writer, let input, writer.status == .writing else { return }
        if !started {
            writer.startSession(atSourceTime: CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
            started = true
        }
        if input.isReadyForMoreMediaData { input.append(sampleBuffer) }
    }

    /// Cierra el archivo y lo pasa a Fotos. done(mensaje) se llama al terminar (en cualquier hilo).
    func stop(done: @escaping (String) -> Void) {
        guard isRecording, let writer, let input, let url else { return }
        isRecording = false
        startDate = nil
        self.writer = nil
        self.input = nil
        guard started else {
            writer.cancelWriting()
            try? FileManager.default.removeItem(at: url)
            done("Grabación vacía: no se guardó")
            return
        }
        input.markAsFinished()
        writer.finishWriting {
            guard writer.status == .completed else {
                done("No se pudo cerrar el video: \(writer.error?.localizedDescription ?? "error")")
                return
            }
            Self.saveToPhotos(url, done: done)
        }
    }

    private static func saveToPhotos(_ url: URL, done: @escaping (String) -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                done("Video guardado en Archivos > En mi iPhone > CerritosCamera (sin permiso para Fotos)")
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetCreationRequest.forAsset().addResource(with: .video, fileURL: url, options: nil)
            }) { ok, error in
                if ok {
                    try? FileManager.default.removeItem(at: url)  // ya está en Fotos: liberar espacio
                    done("Video guardado en Fotos")
                } else {
                    done("Video guardado en Archivos (Fotos falló: \(error?.localizedDescription ?? "error"))")
                }
            }
        }
    }

    private static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "es_CL")
        f.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        return f
    }()

    enum RecorderError: LocalizedError {
        case cannotAdd, cannotStart, noHEVC
        var errorDescription: String? {
            switch self {
            case .cannotAdd: return "El grabador no acepta este formato"
            case .cannotStart: return "No se pudo empezar a grabar"
            case .noHEVC: return "Este iPhone no admite HEVC con el formato elegido; prueba HD en Ajustes"
            }
        }
    }
}
