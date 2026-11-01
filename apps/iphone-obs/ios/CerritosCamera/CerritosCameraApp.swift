import SwiftUI
import AVFoundation

@main
struct CerritosCameraApp: App {
    @StateObject private var camera = CameraService()
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .bottom) {
                CameraPreview(session: camera.session).ignoresSafeArea()
                VStack(spacing: 8) {
                    Text("Cerritos Camera USB").font(.headline)
                    Text(camera.status).multilineTextAlignment(.center)
                    Text("Cuadros enviados: \(camera.framesSent)").font(.caption)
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
