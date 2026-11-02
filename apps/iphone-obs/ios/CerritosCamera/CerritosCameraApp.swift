import SwiftUI
import AVFoundation

@main
struct CerritosCameraApp: App {
    @StateObject private var camera = CameraService()
    @Environment(\.scenePhase) private var phase
    @AppStorage(RecordingProfile.key4K) private var record4K = false
    @AppStorage("usbJPEGQuality") private var jpegQuality = 0.90
    @AppStorage("usbAutoQuality") private var autoQuality = true
    @AppStorage("usbBitrateMbps") private var usbBitrate = 20
    @State private var settings = false
    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .bottom) {
                CameraPreview(session: camera.session).ignoresSafeArea()
                VStack(spacing: 8) {
                    Text("Cerritos Camera USB").font(.headline)
                    Text(camera.status).multilineTextAlignment(.center)
                    Text("Cuadros enviados: \(camera.framesSent)").font(.caption)
                    Text(camera.captureInfo).font(.caption)
                    Text(camera.usbInfo).font(.caption).multilineTextAlignment(.center)
                    Button("Calidad USB y grabación") { settings = true }.disabled(camera.recording)
                    Button(action: { camera.toggleRecording() }) {
                        Label(camera.recording ? "Detener grabación" : "Grabar en el iPhone",
                              systemImage: camera.recording ? "stop.circle.fill" : "record.circle")
                            .font(.headline).padding(.horizontal, 18).padding(.vertical, 10)
                            .background(camera.recording ? Color.red : Color.white.opacity(0.2)).clipShape(Capsule())
                    }
                    if !camera.recordingInfo.isEmpty { Text(camera.recordingInfo).font(.caption) }
                }.padding().frame(maxWidth: .infinity).background(.black.opacity(0.65)).foregroundStyle(.white)
            }
            .onAppear { camera.start(); UIApplication.shared.isIdleTimerDisabled = true }
            .onDisappear { camera.stop(); UIApplication.shared.isIdleTimerDisabled = false }
            .sheet(isPresented: $settings) {
                NavigationView {
                    Form {
                        Section("Calidad USB") {
                            Text(String(format: "Calidad JPEG maxima: %.2f", jpegQuality))
                            Slider(value: $jpegQuality, in: 0.85...0.92, step: 0.01)
                            Toggle("Ajustar JPEG segun ritmo y calor", isOn: $autoQuality)
                            Stepper("Video USB: \(usbBitrate) Mbit/s", value: $usbBitrate, in: 15...25)
                            Text("El receptor elige JPEG, H.264 o HEVC. Se muestran c/s enviados/capturados y el estado termico; iOS no informa temperatura en grados.")
                        }
                        Text("Por defecto: HD 1080p60 en HEVC, 18 Mbit/s. Un tiempo de 22 minutos ocupa unos 3 GB; varía según el video.")
                        Toggle("Permitir grabación local en 4K", isOn: $record4K).disabled(camera.recording)
                        Text("4K usa mucho más espacio y puede calentar el iPhone. Apagado conserva HD. Si el formato no está disponible se usa un respaldo y se muestra la calidad real.")
                        Text("USB/OBS sigue hasta 1080p a 30/60 c/s. Bajar el envío a 30 no cambia los fps de la grabación local.")
                    }.navigationTitle("Grabación local")
                    .toolbar { Button("Listo") { settings = false } }
                }
            }
            .onChange(of: record4K) { _ in camera.applyRecordingSettings() }
            .onChange(of: phase) { value in
                if value == .active { camera.start(); UIApplication.shared.isIdleTimerDisabled = true }
                else { camera.stop(); UIApplication.shared.isIdleTimerDisabled = false }
            }
        }
    }
}
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession
    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
        /// La vista previa gira con la pantalla (layoutSubviews se llama en cada rotación).
        override func layoutSubviews() {
            super.layoutSubviews()
            guard let connection = preview.connection, connection.isVideoOrientationSupported,
                  let interfaz = window?.windowScene?.interfaceOrientation else { return }
            switch interfaz {
            case .portrait: connection.videoOrientation = .portrait
            case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
            case .landscapeLeft: connection.videoOrientation = .landscapeLeft
            default: connection.videoOrientation = .landscapeRight
            }
        }
    }
    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.preview.session = session
        view.preview.videoGravity = .resizeAspect
        if let connection = view.preview.connection, connection.isVideoOrientationSupported {
            connection.videoOrientation = .landscapeRight
        }
        return view
    }
    func updateUIView(_ uiView: PreviewView, context: Context) {}
}
