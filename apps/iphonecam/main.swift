// iPhoneCam — ver y grabar en el Mac la cámara (o la pantalla) del iPhone por cable USB,
// con biblioteca de videos y copia por cable al iPhone (dentro de VLC).

import AppKit
import AVFoundation
import AVKit
import CoreMediaIO

// Permite que macOS publique la pantalla del iPhone conectado por USB como dispositivo de captura.
func enableScreenCaptureDevices() {
    var prop = CMIOObjectPropertyAddress(
        mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyAllowScreenCaptureDevices),
        mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
        mElement: CMIOObjectPropertyElement(kCMIOObjectPropertyElementMain))
    var allow: UInt32 = 1
    CMIOObjectSetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &prop, 0, nil,
                              UInt32(MemoryLayout<UInt32>.size), &allow)
}

let videosFolder: URL = {
    let dir = FileManager.default.urls(for: .moviesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("iPhoneCam", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
}()

func localVideos(excluding: URL? = nil) -> [URL] {
    ((try? FileManager.default.contentsOfDirectory(at: videosFolder, includingPropertiesForKeys: [.fileSizeKey, .creationDateKey],
                                                   options: .skipsHiddenFiles)) ?? [])
        .filter { ["mov", "mp4", "m4v"].contains($0.pathExtension.lowercased()) && $0.standardizedFileURL != excluding?.standardizedFileURL }
        .sorted { $0.lastPathComponent > $1.lastPathComponent }   // más recientes primero
}

// Vista que muestra la cámara en vivo, siempre recortada a su propio tamaño.
final class PreviewView: NSView {
    let previewLayer: AVCaptureVideoPreviewLayer
    init(session: AVCaptureSession) {
        previewLayer = AVCaptureVideoPreviewLayer(session: session)
        super.init(frame: .zero)
        wantsLayer = true
        clipsToBounds = true
        layer?.backgroundColor = NSColor.black.cgColor
        layer?.masksToBounds = true
        previewLayer.videoGravity = .resizeAspect
        layer?.addSublayer(previewLayer)
        setContentHuggingPriority(.defaultLow, for: .vertical)
        setContentCompressionResistancePriority(.defaultLow, for: .vertical)
    }
    required init?(coder: NSCoder) { fatalError() }
    override func layout() {
        super.layout()
        CATransaction.begin(); CATransaction.setDisableActions(true)
        previewLayer.frame = bounds
        CATransaction.commit()
    }
}

func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n == 1 ? one : many)" }

// Las barras de información conservan siempre su altura.
func pinHeight(_ v: NSView) {
    v.setContentHuggingPriority(.required, for: .vertical)
    v.setContentCompressionResistancePriority(.required, for: .vertical)
}

// MARK: - Grabador sin espera
// Los cuadros llegan siempre (AVCaptureVideoDataOutput). Se mantiene un archivo ya creado y listo
// (AVAssetWriter con startWriting hecho), así al pulsar Grabar empieza en el siguiente cuadro (~33 ms).

protocol RecorderDelegate: AnyObject {
    func recorderDidStart()
    func recorderDidFinish(url: URL?, error: String?)
}

final class Recorder: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    let videoOut = AVCaptureVideoDataOutput()
    let audioOut = AVCaptureAudioDataOutput()
    weak var delegate: RecorderDelegate?
    private(set) var isRecording = false            // solo hilo principal
    var onFirstFrame: ((Double) -> Void)?            // para medir la latencia (pruebas)

    private let queue = DispatchQueue(label: "iphonecam.rec", qos: .userInteractive)
    private enum State { case idle, armed, recording, stopping }
    private var state = State.idle
    private typealias Prepared = (writer: AVAssetWriter, video: AVAssetWriterInput, audio: AVAssetWriterInput?, dims: CMVideoDimensions)
    private var prepared: Prepared?
    private var active: Prepared?
    private var finalURL: URL?
    private var startPTS = CMTime.invalid
    private var lastPTS = CMTime.invalid
    private var sawAudio = false
    private var pressTime: CFTimeInterval = 0

    static let tmpDir: URL = {
        let d = videosFolder.appendingPathComponent(".preparando", isDirectory: true)
        try? FileManager.default.removeItem(at: d)          // restos de una sesión anterior
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    func attach(to session: AVCaptureSession) {
        videoOut.alwaysDiscardsLateVideoFrames = true
        videoOut.setSampleBufferDelegate(self, queue: queue)
        audioOut.setSampleBufferDelegate(self, queue: queue)
        if session.canAddOutput(videoOut) { session.addOutput(videoOut) }
        if session.canAddOutput(audioOut) { session.addOutput(audioOut) }
    }

    /// Llamar cuando cambia la cámara o el audio: descarta el archivo preparado y se prepara otro.
    func invalidate() {
        queue.async {
            guard self.state == .idle else { return }
            self.discardPrepared()
            self.sawAudio = false
        }
    }

    func start(to url: URL) {
        isRecording = true
        let t = CACurrentMediaTime()
        queue.async {
            guard self.state == .idle else { return }
            self.pressTime = t
            self.finalURL = url
            self.state = .armed        // el próximo cuadro de video inicia la grabación
        }
    }

    func stop() {
        queue.async {
            switch self.state {
            case .armed:               // no llegó ningún cuadro todavía
                self.state = .idle
                self.finish(url: nil, error: "No llegó video de la cámara.")
            case .recording:
                self.state = .stopping
                guard let a = self.active else { return }
                a.video.markAsFinished(); a.audio?.markAsFinished()
                if self.lastPTS.isValid { a.writer.endSession(atSourceTime: self.lastPTS) }
                a.writer.finishWriting {
                    self.queue.async {
                        var err: String? = a.writer.status == .completed ? nil : (a.writer.error?.localizedDescription ?? "Error al guardar")
                        var out: URL? = nil
                        if err == nil, let dest = self.finalURL {
                            do { try FileManager.default.moveItem(at: a.writer.outputURL, to: dest); out = dest }
                            catch { err = error.localizedDescription }
                        }
                        self.active = nil
                        self.state = .idle
                        self.finish(url: out, error: err)
                    }
                }
            default: break
            }
        }
    }

    private func finish(url: URL?, error: String?) {
        DispatchQueue.main.async {
            self.isRecording = false
            self.delegate?.recorderDidFinish(url: url, error: error)
        }
    }

    private func discardPrepared() {
        if let p = prepared {
            p.writer.cancelWriting()
            try? FileManager.default.removeItem(at: p.writer.outputURL)
        }
        prepared = nil
    }

    private func dims(_ sb: CMSampleBuffer) -> CMVideoDimensions {
        guard let fd = CMSampleBufferGetFormatDescription(sb) else { return CMVideoDimensions(width: 0, height: 0) }
        return CMVideoFormatDescriptionGetDimensions(fd)
    }

    /// Prepara el archivo con el tamaño exacto de los cuadros que llegan (sin reescalar).
    private func prepare(for sb: CMSampleBuffer) {
        let d = dims(sb)
        if let p = prepared, p.dims.width == d.width, p.dims.height == d.height { return }
        discardPrepared()
        guard d.width > 0, var vs = videoOut.recommendedVideoSettingsForAssetWriter(writingTo: .mov) else { return }
        vs[AVVideoWidthKey] = Int(d.width)
        vs[AVVideoHeightKey] = Int(d.height)
        let url = Recorder.tmpDir.appendingPathComponent(UUID().uuidString + ".mov")
        guard let w = try? AVAssetWriter(outputURL: url, fileType: .mov) else { return }
        let vi = AVAssetWriterInput(mediaType: .video, outputSettings: vs)
        vi.expectsMediaDataInRealTime = true
        guard w.canAdd(vi) else { return }
        w.add(vi)
        var ai: AVAssetWriterInput? = nil
        if audioOut.connection(with: .audio) != nil,
           let aset = audioOut.recommendedAudioSettingsForAssetWriter(writingTo: .mov) {
            let input = AVAssetWriterInput(mediaType: .audio, outputSettings: aset)
            input.expectsMediaDataInRealTime = true
            if w.canAdd(input) { w.add(input); ai = input }
        }
        guard w.startWriting() else { return }
        prepared = (w, vi, ai, d)
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        let pts = CMSampleBufferGetPresentationTimeStamp(sb)
        if output === audioOut {
            sawAudio = true
            if state == .recording, let a = active?.audio, startPTS.isValid, pts >= startPTS, a.isReadyForMoreMediaData {
                a.append(sb)
            }
            return
        }
        switch state {
        case .idle:
            // Prepara el próximo archivo en cuanto se conoce el formato (y el audio, si lo hay).
            if audioOut.connection(with: .audio) == nil || sawAudio { prepare(for: sb) }
        case .armed:
            prepare(for: sb)
            guard let p = prepared else { return }
            prepared = nil
            active = p
            startPTS = pts
            p.writer.startSession(atSourceTime: pts)
            if p.video.isReadyForMoreMediaData { p.video.append(sb) }
            lastPTS = pts
            state = .recording
            let latency = CACurrentMediaTime() - pressTime
            DispatchQueue.main.async { self.onFirstFrame?(latency); self.delegate?.recorderDidStart() }
        case .recording:
            if let v = active?.video, v.isReadyForMoreMediaData { v.append(sb); lastPTS = pts }
        case .stopping:
            break
        }
    }
}

// MARK: - Copia al iPhone (ayudante iphonecam-push, una operación a la vez)

enum PhoneResult {
    case ok, noPhone, noApp, failed(String)
    /// No cupo todo: `required` = espacio libre que haría falta (videos + margen), `free` = libre ahora.
    case noSpace(required: Int64, free: Int64)
}

func bytes(_ n: Int64) -> String { ByteCountFormatter.string(fromByteCount: max(n, 0), countStyle: .file) }

final class Phone {
    static let shared = Phone()
    // App del iPhone donde se guarda la copia. Cambiar con: defaults write local.iphonecam phoneApp <bundle id>
    let app = UserDefaults.standard.string(forKey: "phoneApp") ?? "org.videolan.vlc-ios"
    let remoteDir = "iPhoneCam"
    private let queue = DispatchQueue(label: "iphonecam.phone")
    static let reserve: Int64 = 300 * 1024 * 1024   // margen que se deja libre (el ayudante informa el real)
    private(set) var lastFree: Int64?                 // espacio libre en el iPhone en la última consulta

    private func run(_ args: [String]) -> (Int32, [String]) {
        guard let helper = Bundle.main.url(forAuxiliaryExecutable: "iphonecam-push") else { return (1, ["ERR falta el ayudante de copia"]) }
        let p = Process(); p.executableURL = helper; p.arguments = args
        let pipe = Pipe(); p.standardOutput = pipe; p.standardError = pipe
        do { try p.run() } catch { return (1, ["ERR \(error.localizedDescription)"]) }
        let out = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        p.waitUntilExit()
        return (p.terminationStatus, out.split(separator: "\n").map(String.init))
    }

    private func result(_ code: Int32, _ lines: [String]) -> PhoneResult {
        let free = lines.first { $0.hasPrefix("FREE ") }.flatMap { Int64($0.dropFirst(5)) }
        if let f = free, f >= 0 { DispatchQueue.main.async { self.lastFree = f } }
        switch code {
        case 0: return .ok
        case 2: return .noPhone
        case 3: return .noApp
        case 4:
            let pending = lines.filter { $0.hasPrefix("NOSPACE ") }
                .compactMap { Int64($0.split(separator: " ")[1]) }.reduce(0, +)
            let reserve = lines.first { $0.hasPrefix("RESERVE ") }.flatMap { Int64($0.dropFirst(8)) } ?? Phone.reserve
            return .noSpace(required: pending + reserve, free: max(free ?? 0, 0))
        default: return .failed(lines.first { $0.hasPrefix("ERR ") }.map { String($0.dropFirst(4)) } ?? "Error al copiar")
        }
    }

    /// Nombre → tamaño de los videos que ya están en el iPhone.
    func list(_ done: @escaping (PhoneResult, [String: Int64]) -> Void) {
        queue.async {
            let (code, lines) = self.run(["--list", self.app, self.remoteDir])
            var files: [String: Int64] = [:]
            for l in lines where l.hasPrefix("FILE ") {
                let parts = l.dropFirst(5).split(separator: " ", maxSplits: 1)
                if parts.count == 2 { files[String(parts[1])] = Int64(parts[0]) ?? -1 }
            }
            let r = self.result(code, lines)
            DispatchQueue.main.async { done(r, files) }
        }
    }

    /// Copia los archivos (los que ya están con el mismo tamaño se saltan).
    func push(_ urls: [URL], _ done: @escaping (PhoneResult, _ copied: Int, _ skipped: Int) -> Void) {
        queue.async {
            let (code, lines) = self.run([self.app, self.remoteDir] + urls.map(\.path))
            let copied = lines.filter { $0.hasPrefix("OK ") }.count
            let skipped = lines.filter { $0.hasPrefix("SKIP ") }.count
            let r = self.result(code, lines)
            DispatchQueue.main.async { done(r, copied, skipped) }
        }
    }

    static func message(_ r: PhoneResult) -> String {
        switch r {
        case .ok: return ""
        case .noPhone: return "⚠️ iPhone no conectado por cable o bloqueado."
        case .noApp: return "⚠️ Instala VLC (gratis) en el iPhone para guardar la copia allí."
        case .failed(let m): return "⚠️ \(m)"
        case .noSpace(let required, let free):
            return "⚠️ iPhone sin espacio: faltan \(bytes(required - free)) (hay \(bytes(free)) libres). Los videos siguen guardados en el Mac."
        }
    }
}

// MARK: - Pestaña "Videos": listado, reproducción y estado en el iPhone

final class Video {
    let url: URL
    let size: Int64
    let date: Date
    var duration: Double?
    init(url: URL) {
        self.url = url
        let v = try? url.resourceValues(forKeys: [.fileSizeKey, .creationDateKey])
        size = Int64(v?.fileSize ?? 0)
        date = v?.creationDate ?? .distantPast
    }
    var name: String { url.lastPathComponent }
}

final class Library: NSObject, NSTableViewDataSource, NSTableViewDelegate, NSSplitViewDelegate {
    var videos: [Video] = []
    var onPhone: [String: Int64]? = nil     // nil = estado desconocido (sin iPhone)
    var excluding: () -> URL? = { nil }     // el video que se está grabando
    var durationCache: [URL: Double] = [:]

    let view = NSView()
    let table = NSTableView()
    let player = AVPlayerView()
    let split = NSSplitView()
    let placeholder = NSTextField(labelWithString: "Selecciona un video de la lista para verlo")
    var didSetDivider = false
    let status = NSTextField(labelWithString: "")
    let copyButton = NSButton(title: "Copiar seleccionados al iPhone", target: nil, action: nil)
    let refreshButton = NSButton(title: "Actualizar", target: nil, action: nil)
    let finderButton = NSButton(title: "Mostrar en Finder", target: nil, action: nil)
    let selectMissing = NSButton(title: "Seleccionar los que faltan", target: nil, action: nil)
    let autoCheck = NSButton(checkboxWithTitle: "Copiar automáticamente al terminar de grabar", target: nil, action: nil)

    var autoCopy: Bool {
        get { UserDefaults.standard.object(forKey: "autoCopy") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "autoCopy") }
    }

    override init() {
        super.init()
        let cols: [(String, String, CGFloat)] = [("phone", "iPhone", 54), ("name", "Nombre", 220), ("date", "Fecha", 120),
                                                  ("dur", "Duración", 70), ("size", "Tamaño", 76)]
        for (id, title, w) in cols {
            let c = NSTableColumn(identifier: NSUserInterfaceItemIdentifier(id))
            c.title = title; c.width = w; c.minWidth = id == "name" ? 120 : w
            // Solo la columna Nombre se estira; el resto mantiene su ancho.
            c.resizingMask = id == "name" ? [.autoresizingMask, .userResizingMask] : .userResizingMask
            if ["phone", "dur", "size"].contains(id) { c.headerCell.alignment = id == "phone" ? .center : .right }
            table.addTableColumn(c)
        }
        table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        table.rowHeight = 24
        table.dataSource = self
        table.delegate = self
        table.allowsMultipleSelection = true
        table.usesAlternatingRowBackgroundColors = true
        table.style = .inset
        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.hasVerticalScroller = true

        player.controlsStyle = .inline
        player.showsFullScreenToggleButton = true
        player.clipsToBounds = true
        player.isHidden = true
        scroll.setContentCompressionResistancePriority(.defaultLow, for: .vertical)

        // Panel derecho: reproductor, o un mensaje cuando no hay video elegido.
        // Sin restricciones de Auto Layout dentro de los paneles: así el separador se arrastra libremente.
        let right = NSView(frame: NSRect(x: 0, y: 0, width: 320, height: 400))
        right.wantsLayer = true
        right.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.25).cgColor
        right.clipsToBounds = true
        player.frame = right.bounds
        player.autoresizingMask = [.width, .height]
        placeholder.textColor = .secondaryLabelColor
        placeholder.alignment = .center
        placeholder.maximumNumberOfLines = 0
        placeholder.lineBreakMode = .byWordWrapping
        placeholder.frame = NSRect(x: 12, y: right.bounds.midY - 20, width: right.bounds.width - 24, height: 40)
        placeholder.autoresizingMask = [.width, .minYMargin, .maxYMargin]
        right.addSubview(player)
        right.addSubview(placeholder)

        split.isVertical = true
        split.dividerStyle = .thick          // separador más ancho: fácil de agarrar y arrastrar
        split.addArrangedSubview(scroll)
        split.addArrangedSubview(right)
        split.setHoldingPriority(.defaultHigh, forSubviewAt: 0)   // al agrandar la ventana crece el reproductor
        split.setHoldingPriority(.defaultLow, forSubviewAt: 1)
        split.delegate = self

        for (b, sel) in [(copyButton, #selector(copySelected)), (refreshButton, #selector(refresh)),
                         (finderButton, #selector(showInFinder)), (selectMissing, #selector(selectMissingOnes)),
                         (autoCheck, #selector(toggleAuto))] {
            b.target = self; b.action = sel
        }
        copyButton.bezelStyle = .rounded
        copyButton.keyEquivalent = "\r"
        autoCheck.state = autoCopy ? .on : .off
        status.textColor = .secondaryLabelColor
        status.lineBreakMode = .byTruncatingTail
        status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let bar1 = NSStackView(views: [refreshButton, finderButton, selectMissing, NSView(), autoCheck])
        let bar2 = NSStackView(views: [status, NSView(), copyButton])
        for b in [bar1, bar2] { b.orientation = .horizontal; b.spacing = 8 }
        bar1.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 4, right: 12)
        bar2.edgeInsets = NSEdgeInsets(top: 0, left: 12, bottom: 8, right: 12)

        let root = NSStackView(views: [split, bar1, bar2])
        root.orientation = .vertical
        root.alignment = .width
        root.spacing = 0
        split.setContentHuggingPriority(.defaultLow, for: .vertical)
        split.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        split.clipsToBounds = true
        pinHeight(bar1); pinHeight(bar2)
        view.clipsToBounds = true
        root.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(root)
        NSLayoutConstraint.activate([root.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                                     root.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                                     root.topAnchor.constraint(equalTo: view.topAnchor),
                                     root.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        updateButtons()
    }

    // Límites del separador: la lista mínimo 420 pt, el reproductor mínimo 160 pt.
    func splitView(_ sv: NSSplitView, constrainMinCoordinate p: CGFloat, ofSubviewAt i: Int) -> CGFloat { max(p, 420) }
    func splitView(_ sv: NSSplitView, constrainMaxCoordinate p: CGFloat, ofSubviewAt i: Int) -> CGFloat { min(p, sv.bounds.width - 160) }
    func splitView(_ sv: NSSplitView, canCollapseSubview v: NSView) -> Bool { false }

    // Ancho inicial: la lista muestra todas sus columnas y el reproductor usa el resto.
    func setInitialDivider() {
        guard !didSetDivider, split.bounds.width > 0 else { return }
        didSetDivider = true
        // Si el usuario ya movió el separador, se usa la posición guardada.
        let saved = UserDefaults.standard.double(forKey: "playerWidthFraction")
        let fraction = saved > 0 ? saved : 0.32   // por defecto el reproductor ocupa ~1/3
        split.setPosition(split.bounds.width * (1 - fraction), ofDividerAt: 0)
        NotificationCenter.default.addObserver(forName: NSSplitView.didResizeSubviewsNotification, object: split, queue: .main) { [weak self] _ in
            guard let self, self.split.bounds.width > 0, self.split.arrangedSubviews.count == 2 else { return }
            let w = self.split.arrangedSubviews[1].frame.width
            UserDefaults.standard.set(Double(w / self.split.bounds.width), forKey: "playerWidthFraction")
        }
        table.sizeToFit()
    }

    // Recarga la lista local y consulta qué hay en el iPhone.
    @objc func refresh() {
        view.layoutSubtreeIfNeeded()
        setInitialDivider()
        let selected = Set(table.selectedRowIndexes.map { videos[$0].url })
        videos = localVideos(excluding: excluding()).map(Video.init)
        for v in videos { v.duration = durationCache[v.url] }
        table.reloadData()
        let idx = IndexSet(videos.indices.filter { selected.contains(videos[$0].url) })
        table.selectRowIndexes(idx, byExtendingSelection: false)
        loadDurations()
        status.stringValue = videos.isEmpty ? "Todavía no hay videos grabados." : "\(videos.count) videos en el Mac · consultando iPhone…"
        Phone.shared.list { r, files in
            if case .ok = r { self.onPhone = files } else { self.onPhone = nil }
            self.table.reloadData(forRowIndexes: IndexSet(self.videos.indices), columnIndexes: IndexSet(integer: 0))
            self.status.stringValue = self.summary(r)
        }
    }

    func isOnPhone(_ v: Video) -> Bool? {
        guard let p = onPhone else { return nil }
        return p[v.name] == v.size
    }

    func summary(_ r: PhoneResult) -> String {
        if case .ok = r {
            let n = videos.filter { isOnPhone($0) == true }.count
            let falta = videos.count - n
            let libre = Phone.shared.lastFree.map { " · \(bytes($0)) libres en el iPhone" } ?? ""
            return "\(plural(videos.count, "video", "videos")) en el Mac · \(n) en el iPhone" + (falta == 0 ? " · ✓ todo copiado" : " · \(falta) por copiar") + libre
        }
        return "\(plural(videos.count, "video", "videos")) en el Mac · " + Phone.message(r)
    }

    func loadDurations() {
        for v in videos where v.duration == nil {
            let asset = AVURLAsset(url: v.url)
            Task {
                let d = (try? await asset.load(.duration)).map { CMTimeGetSeconds($0) } ?? 0
                await MainActor.run {
                    self.durationCache[v.url] = d
                    v.duration = d
                    if let row = self.videos.firstIndex(where: { $0 === v }) {
                        self.table.reloadData(forRowIndexes: IndexSet(integer: row), columnIndexes: IndexSet(integer: 3))
                    }
                }
            }
        }
    }

    func numberOfRows(in tableView: NSTableView) -> Int { videos.count }

    func tableView(_ tableView: NSTableView, viewFor col: NSTableColumn?, row: Int) -> NSView? {
        guard let id = col?.identifier.rawValue else { return nil }
        let v = videos[row]
        let field = (tableView.makeView(withIdentifier: NSUserInterfaceItemIdentifier(id), owner: self) as? NSTextField)
            ?? { let f = NSTextField(labelWithString: ""); f.identifier = NSUserInterfaceItemIdentifier(id)
                 f.lineBreakMode = .byTruncatingMiddle; return f }()
        field.textColor = .labelColor
        field.alignment = ["dur", "size"].contains(id) ? .right : .left
        switch id {
        case "phone":
            switch isOnPhone(v) {
            case true?: field.stringValue = "✅"
            case false?: field.stringValue = "—"; field.textColor = .secondaryLabelColor
            case nil: field.stringValue = "?"; field.textColor = .tertiaryLabelColor
            }
            field.alignment = .center
        case "name": field.stringValue = v.name.replacingOccurrences(of: ".mov", with: "")
        case "date": field.stringValue = DateFormatter.localizedString(from: v.date, dateStyle: .short, timeStyle: .short)
        case "dur":
            if let d = v.duration { let s = Int(d.rounded()); field.stringValue = String(format: "%d:%02d", s / 60, s % 60) }
            else { field.stringValue = "…" }
        case "size": field.stringValue = ByteCountFormatter.string(fromByteCount: v.size, countStyle: .file)
        default: break
        }
        return field
    }

    func tableViewSelectionDidChange(_ n: Notification) {
        updateButtons()
        let rows = table.selectedRowIndexes
        if rows.count == 1, let r = rows.first {
            let url = videos[r].url
            if (player.player?.currentItem?.asset as? AVURLAsset)?.url != url {
                player.player = AVPlayer(url: url)
                player.isHidden = false
                placeholder.isHidden = true
                player.player?.play()
            }
        } else if rows.isEmpty {
            stopPlayback()
        }
    }

    func stopPlayback() {
        player.player?.pause(); player.player = nil
        player.isHidden = true
        placeholder.isHidden = false
    }

    func updateButtons() {
        let n = table.selectedRowIndexes.count
        copyButton.isEnabled = n > 0
        copyButton.title = n > 1 ? "Copiar \(n) videos al iPhone" : "Copiar seleccionado al iPhone"
        finderButton.isEnabled = n > 0
    }

    @objc func selectMissingOnes() {
        guard onPhone != nil else { NSSound.beep(); status.stringValue = "No sé qué hay en el iPhone: conéctalo y pulsa Actualizar."; return }
        table.selectRowIndexes(IndexSet(videos.indices.filter { isOnPhone(videos[$0]) == false }), byExtendingSelection: false)
    }

    @objc func showInFinder() {
        NSWorkspace.shared.activateFileViewerSelecting(table.selectedRowIndexes.map { videos[$0].url })
    }

    @objc func toggleAuto() { autoCopy = autoCheck.state == .on }

    @objc func copySelected() {
        let urls = table.selectedRowIndexes.map { videos[$0].url }
        guard !urls.isEmpty else { return }
        copyButton.isEnabled = false
        status.stringValue = "Copiando \(urls.count) video(s) al iPhone…"
        Phone.shared.push(urls) { r, copied, skipped in
            self.updateButtons()
            if case .ok = r {
                self.status.stringValue = "✓ Copiados \(copied)" + (skipped > 0 ? " (\(skipped) ya estaban)" : "")
            } else {
                self.status.stringValue = Phone.message(r) + (copied > 0 ? " (\(copied) copiados)" : "")
            }
            Phone.shared.list { r2, files in
                if case .ok = r2 { self.onPhone = files }
                self.table.reloadData(forRowIndexes: IndexSet(self.videos.indices), columnIndexes: IndexSet(integer: 0))
            }
        }
    }
}

// MARK: - Ventana principal con pestañas "Grabar" y "Videos"

final class Controller: NSObject, RecorderDelegate, NSTabViewDelegate {
    let session = AVCaptureSession()
    let recorder = Recorder()
    var videoInput: AVCaptureDeviceInput?
    var audioInput: AVCaptureDeviceInput?
    var videoDevices: [AVCaptureDevice] = []
    var audioDevices: [AVCaptureDevice] = []

    let window: NSWindow
    let tabs = NSTabView()
    let library = Library()
    lazy var previewView = PreviewView(session: session)
    let videoPopup = NSPopUpButton()
    let audioPopup = NSPopUpButton()
    let fpsPopup = NSPopUpButton()
    var fpsOptions: [Int] = []
    var preferredFPS: Int {
        get { UserDefaults.standard.object(forKey: "fps") as? Int ?? 30 }
        set { UserDefaults.standard.set(newValue, forKey: "fps") }
    }
    let recordButton = NSButton(title: "● Grabar", target: nil, action: nil)
    let folderButton = NSButton(title: "Abrir carpeta", target: nil, action: nil)
    let phoneStatus = NSTextField(labelWithString: "")
    let status = NSTextField(labelWithString: "Conecta el iPhone por cable…")
    var timer: Timer?
    var recordStart: Date?
    var autoPending = false   // hay videos nuevos aún sin copiar al iPhone
    var waitingForSpace: Int64?   // si el iPhone se llenó: espacio libre que hace falta para reintentar

    override init() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1000, height: 660),
                          styleMask: [.titled, .closable, .resizable, .miniaturizable],
                          backing: .buffered, defer: false)
        super.init()
        buildUI()
        session.sessionPreset = .high
        recorder.attach(to: session)
        recorder.delegate = self

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(devicesChanged), name: AVCaptureDevice.wasConnectedNotification, object: nil)
        nc.addObserver(self, selector: #selector(devicesChanged), name: AVCaptureDevice.wasDisconnectedNotification, object: nil)
        nc.addObserver(self, selector: #selector(sessionError(_:)), name: AVCaptureSession.runtimeErrorNotification, object: session)

        requestAccess()
        // Si quedó una copia automática pendiente (iPhone desconectado), reintenta cada minuto.
        Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { _ in
            guard self.autoPending && !self.recorder.isRecording else { return }
            if let required = self.waitingForSpace {
                // Solo consulta el espacio libre (rápido); copia cuando ya alcanza.
                Phone.shared.list { r, _ in
                    guard case .ok = r, let free = Phone.shared.lastFree else { return }
                    if free >= required { self.autoCopyToPhone() }
                    else { self.phoneStatus.stringValue = Phone.message(.noSpace(required: required, free: free)) + " Se copiará cuando haya espacio." }
                }
            } else {
                self.autoCopyToPhone()
            }
        }
    }

    func buildUI() {
        window.title = "iPhoneCam"
        window.minSize = NSSize(width: 720, height: 420)
        window.center()

        videoPopup.target = self; videoPopup.action = #selector(videoSelected)
        audioPopup.target = self; audioPopup.action = #selector(audioSelected)
        fpsPopup.target = self; fpsPopup.action = #selector(fpsSelected)
        recordButton.target = self; recordButton.action = #selector(toggleRecord)
        recordButton.bezelStyle = .rounded
        folderButton.target = self; folderButton.action = #selector(openFolder)
        for f in [status, phoneStatus] {
            f.textColor = .secondaryLabelColor
            f.lineBreakMode = .byTruncatingTail
            f.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        }

        let bar = NSStackView(views: [NSTextField(labelWithString: "Video:"), videoPopup,
                                      NSTextField(labelWithString: "Audio:"), audioPopup,
                                      NSTextField(labelWithString: "FPS:"), fpsPopup,
                                      status, NSView(), folderButton, recordButton])
        bar.orientation = .horizontal
        bar.spacing = 8
        bar.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 4, right: 12)
        let bar2 = NSStackView(views: [NSTextField(labelWithString: "Respaldo iPhone:"), phoneStatus, NSView()])
        bar2.orientation = .horizontal
        bar2.edgeInsets = NSEdgeInsets(top: 0, left: 12, bottom: 8, right: 12)
        videoPopup.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)
        pinHeight(bar); pinHeight(bar2)

        let recordView = NSStackView(views: [previewView, bar, bar2])
        recordView.orientation = .vertical
        recordView.spacing = 0
        recordView.alignment = .width
        recordView.clipsToBounds = true

        let t1 = NSTabViewItem(identifier: "rec"); t1.label = "Grabar"; t1.view = recordView
        let t2 = NSTabViewItem(identifier: "lib"); t2.label = "Videos"; t2.view = library.view
        tabs.addTabViewItem(t1)
        tabs.addTabViewItem(t2)
        tabs.delegate = self
        window.contentView = tabs
        window.makeKeyAndOrderFront(nil)
    }

    func tabView(_ tabView: NSTabView, didSelect item: NSTabViewItem?) {
        if (item?.identifier as? String) == "lib" { library.refresh() } else { library.stopPlayback() }
    }

    @objc func showRecord() { tabs.selectTabViewItem(at: 0) }
    @objc func showLibrary() { tabs.selectTabViewItem(at: 1) }

    func requestAccess() {
        AVCaptureDevice.requestAccess(for: .video) { ok in
            AVCaptureDevice.requestAccess(for: .audio) { _ in
                DispatchQueue.main.async {
                    if !ok { self.status.stringValue = "Sin permiso de cámara: actívalo en Ajustes > Privacidad > Cámara." }
                    self.refreshDevices()
                    // La pantalla del iPhone puede tardar unos segundos en aparecer tras habilitarla.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.refreshDevices() }
                }
            }
        }
    }

    func discoverVideo() -> [AVCaptureDevice] {
        let types: [AVCaptureDevice.DeviceType] = [.continuityCamera, .external, .builtInWideAngleCamera, .deskViewCamera]
        var list = AVCaptureDevice.DiscoverySession(deviceTypes: types, mediaType: nil, position: .unspecified).devices
            .filter { $0.hasMediaType(.video) || $0.hasMediaType(.muxed) }
        list.sort { score($0) > score($1) }   // primero lo que viene del iPhone
        return list
    }

    func score(_ d: AVCaptureDevice) -> Int {
        if d.deviceType == .continuityCamera { return 3 }
        if d.hasMediaType(.muxed) { return 2 }
        if d.deviceType == .external { return 1 }
        return 0
    }

    func label(_ d: AVCaptureDevice) -> String {
        if d.deviceType == .continuityCamera { return "📱 Cámara: \(d.localizedName)" }
        if d.hasMediaType(.muxed) { return "📱 Pantalla: \(d.localizedName)" }
        return d.localizedName
    }

    @objc func devicesChanged() { DispatchQueue.main.async { self.refreshDevices() } }

    func refreshDevices() {
        let currentVideo = videoInput?.device.uniqueID
        videoDevices = discoverVideo()
        videoPopup.removeAllItems()
        videoPopup.addItems(withTitles: videoDevices.map(label))

        audioDevices = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external],
                                                        mediaType: .audio, position: .unspecified).devices
        audioPopup.removeAllItems()
        audioPopup.addItem(withTitle: "Sin audio")
        audioPopup.addItems(withTitles: audioDevices.map { $0.localizedName })
        if let cur = audioInput?.device.uniqueID, let i = audioDevices.firstIndex(where: { $0.uniqueID == cur }) {
            audioPopup.selectItem(at: i + 1)
        } else {
            if let i = audioDevices.firstIndex(where: { $0.localizedName.localizedCaseInsensitiveContains("iphone") }) {
                audioPopup.selectItem(at: i + 1)
            }
            audioSelected()
        }

        if videoDevices.isEmpty { status.stringValue = "No hay cámaras. Conecta y desbloquea el iPhone."; return }
        if let cur = currentVideo, let i = videoDevices.firstIndex(where: { $0.uniqueID == cur }) {
            videoPopup.selectItem(at: i)
        } else {
            videoPopup.selectItem(at: 0)
            videoSelected()
        }
    }

    @objc func videoSelected() {
        let i = videoPopup.indexOfSelectedItem
        guard i >= 0, i < videoDevices.count else { return }
        let dev = videoDevices[i]
        session.beginConfiguration()
        if let old = videoInput { session.removeInput(old); videoInput = nil }
        if session.canSetSessionPreset(.high) { session.sessionPreset = .high }
        do {
            let input = try AVCaptureDeviceInput(device: dev)
            if session.canAddInput(input) { session.addInput(input); videoInput = input }
            status.stringValue = "En vivo: \(dev.localizedName)"
        } catch {
            status.stringValue = "Error: \(error.localizedDescription)"
        }
        // Un dispositivo "muxed" (pantalla del iPhone) ya trae su audio; evitamos duplicar.
        if dev.hasMediaType(.muxed), let a = audioInput { session.removeInput(a); audioInput = nil; audioPopup.selectItem(at: 0) }
        session.commitConfiguration()
        updateFpsOptions()
        applyFrameRate()
        recorder.invalidate()
        if !session.isRunning { DispatchQueue.global(qos: .userInitiated).async { self.session.startRunning() } }
    }

    // MARK: Cuadros por segundo

    func supports(_ f: AVCaptureDevice.Format, _ fps: Int) -> Bool {
        f.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= Double(fps) + 0.01 && $0.maxFrameRate >= Double(fps) - 0.01 }
    }

    /// Mejor formato para esos fps: el más grande hasta 1920×1080 (si no hay, el más chico disponible).
    func bestFormat(_ dev: AVCaptureDevice, fps: Int) -> AVCaptureDevice.Format? {
        let area: (AVCaptureDevice.Format) -> Int32 = {
            let d = CMVideoFormatDescriptionGetDimensions($0.formatDescription); return d.width * d.height }
        let ok = dev.formats.filter { supports($0, fps) }
        let upTo1080 = ok.filter { area($0) <= 1920 * 1080 }
        return upTo1080.max { area($0) < area($1) } ?? ok.min { area($0) < area($1) }
    }

    func updateFpsOptions() {
        fpsPopup.removeAllItems()
        fpsOptions = []
        guard let dev = videoInput?.device, !dev.hasMediaType(.muxed) else {
            fpsPopup.addItem(withTitle: "Auto"); fpsPopup.isEnabled = false; return
        }
        fpsOptions = [30, 60].filter { fps in dev.formats.contains { supports($0, fps) } }
        if fpsOptions.isEmpty {
            let maxRate = Int(dev.activeFormat.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0)
            fpsPopup.addItem(withTitle: maxRate > 0 ? "\(maxRate) fps" : "Auto"); fpsPopup.isEnabled = false; return
        }
        fpsPopup.addItems(withTitles: fpsOptions.map { "\($0) fps" })
        let pick = fpsOptions.contains(preferredFPS) ? preferredFPS : fpsOptions[0]
        fpsPopup.selectItem(at: fpsOptions.firstIndex(of: pick)!)
        fpsPopup.isEnabled = fpsOptions.count > 1 && !recorder.isRecording
        fpsPopup.toolTip = fpsOptions.count > 1 ? nil : "Esta cámara solo permite \(fpsOptions[0]) fps"
    }

    @objc func fpsSelected() {
        let i = fpsPopup.indexOfSelectedItem
        guard i >= 0, i < fpsOptions.count else { return }
        preferredFPS = fpsOptions[i]
        applyFrameRate()
        recorder.invalidate()
    }

    func applyFrameRate() {
        let i = fpsPopup.indexOfSelectedItem
        guard i >= 0, i < fpsOptions.count, let dev = videoInput?.device,
              let format = bestFormat(dev, fps: fpsOptions[i]) else { return }
        let fps = fpsOptions[i]
        do {
            try dev.lockForConfiguration()
            dev.activeFormat = format
            let d = CMTime(value: 1, timescale: CMTimeScale(fps))
            dev.activeVideoMinFrameDuration = d
            dev.activeVideoMaxFrameDuration = d
            dev.unlockForConfiguration()
            let dim = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
            status.stringValue = "En vivo: \(dev.localizedName) · \(dim.width)×\(dim.height) · \(fps) fps"
        } catch {
            status.stringValue = "No se pudo cambiar a \(fps) fps: \(error.localizedDescription)"
        }
    }

    @objc func audioSelected() {
        session.beginConfiguration()
        if let old = audioInput { session.removeInput(old); audioInput = nil }
        let i = audioPopup.indexOfSelectedItem - 1
        if i >= 0, i < audioDevices.count, let input = try? AVCaptureDeviceInput(device: audioDevices[i]),
           session.canAddInput(input) {
            session.addInput(input); audioInput = input
        }
        session.commitConfiguration()
        recorder.invalidate()
    }

    @objc func sessionError(_ n: Notification) {
        let err = n.userInfo?[AVCaptureSessionErrorKey] as? Error
        DispatchQueue.main.async { self.status.stringValue = "Error de captura: \(err?.localizedDescription ?? "?")" }
    }

    @objc func toggleRecord() {
        if recorder.isRecording {
            recorder.stop()
            timer?.invalidate(); timer = nil
            recordButton.isEnabled = false
            status.stringValue = "Guardando…"
            return
        }
        guard videoInput != nil else { NSSound.beep(); return }
        showRecord()
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd 'a las' HH.mm.ss"
        let url = videosFolder.appendingPathComponent("iPhoneCam \(f.string(from: Date())).mov")
        recorder.start(to: url)
        // La interfaz cambia al instante, sin esperar.
        recordStart = Date()
        recordButton.title = "■ Detener"
        videoPopup.isEnabled = false; audioPopup.isEnabled = false; fpsPopup.isEnabled = false
        status.stringValue = "● Grabando 00:00"
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
            let s = Int(Date().timeIntervalSince(self.recordStart ?? Date()))
            self.status.stringValue = String(format: "● Grabando %02d:%02d", s / 60, s % 60)
        }
    }

    // Copia automática: sube al iPhone todos los videos que falten.
    func autoCopyToPhone() {
        let files = localVideos()
        guard !files.isEmpty else { autoPending = false; return }
        phoneStatus.stringValue = "Copiando al iPhone…"
        Phone.shared.push(files) { r, copied, skipped in
            let f = DateFormatter(); f.dateFormat = "HH:mm"
            self.waitingForSpace = nil
            if case .ok = r {
                self.autoPending = false
                self.phoneStatus.stringValue = "✓ \(copied + skipped) videos en el iPhone (\(copied) nuevos) · \(f.string(from: Date()))"
            } else if case .noSpace(let required, _) = r {
                self.waitingForSpace = required
                self.phoneStatus.stringValue = Phone.message(r) + (copied > 0 ? " (\(copied) sí se copiaron)" : "") + " Se copiará cuando haya espacio."
            } else {
                self.phoneStatus.stringValue = Phone.message(r) + " Se reintentará cada minuto."
            }
            if self.tabs.selectedTabViewItem?.identifier as? String == "lib" { self.library.refresh() }
        }
    }

    @objc func openFolder() { NSWorkspace.shared.open(videosFolder) }

    func recorderDidStart() {}

    func recorderDidFinish(url: URL?, error: String?) {
        if (NSApp.delegate as? AppDelegate)?.quitting == true { NSApp.reply(toApplicationShouldTerminate: true); return }
        timer?.invalidate(); timer = nil
        recordButton.title = "● Grabar"
        recordButton.isEnabled = true
        videoPopup.isEnabled = true; audioPopup.isEnabled = true
        fpsPopup.isEnabled = fpsOptions.count > 1
        guard let url = url else {
            status.stringValue = "Error al grabar: \(error ?? "desconocido")"
            return
        }
        status.stringValue = "Guardado en el Mac: \(url.lastPathComponent)"
        if library.autoCopy {
            autoPending = true
            autoCopyToPhone()
        } else {
            phoneStatus.stringValue = "Copia automática desactivada: elige qué copiar en la pestaña Videos."
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var controller: Controller!
    func applicationDidFinishLaunching(_ n: Notification) {
        enableScreenCaptureDevices()
        controller = Controller()
        buildMenu()
        NSApp.activate(ignoringOtherApps: true)
    }
    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Salir de iPhoneCam", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let viewMenu = NSMenu(title: "Ver")
        let rec = viewMenu.addItem(withTitle: "Grabar", action: #selector(Controller.showRecord), keyEquivalent: "1")
        let lib = viewMenu.addItem(withTitle: "Videos", action: #selector(Controller.showLibrary), keyEquivalent: "2")
        viewMenu.addItem(.separator())
        let start = viewMenu.addItem(withTitle: "Grabar / Detener", action: #selector(Controller.toggleRecord), keyEquivalent: "r")
        for i in [rec, lib, start] { i.target = controller }
        viewItem.submenu = viewMenu
        NSApp.mainMenu = main
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    var quitting = false
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard controller.recorder.isRecording else { return .terminateNow }
        // Termina de guardar el video antes de salir.
        quitting = true
        controller.toggleRecord()
        return .terminateLater
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
