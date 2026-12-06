import Foundation
import Network

/// Entrada local de velocidades. No recibe video ni controla el enlace BLE.
@MainActor
final class AutomationBridge {
    private weak var ble: BLEController?
    private var listener: NWListener?
    private var connections: [NWConnection] = []
    private var authenticated: Set<ObjectIdentifier> = []
    private var controlToken = ""
    private var watchdog: Task<Void, Never>?
    private var lastTarget: Date?
    private var pan = 0      // milésimas (-1000..1000); la escala 24/18 la pone MandoGimbal
    private var tilt = 0
    private struct Target: Decodable { let pan: Double; let tilt: Double }

    init(ble: BLEController) {
        self.ble = ble
        do {
            controlToken = try Self.loadControlToken()
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 8766)
            let server = try NWListener(using: params)
            listener = server
            server.newConnectionHandler = { [weak self] connection in
                Task { @MainActor in
                    guard let self else { connection.cancel(); return }
                    self.connections.removeAll { connection in
                        if case .cancelled = connection.state { return true }; return false
                    }
                    guard self.connections.isEmpty else { connection.cancel(); return }
                    self.connections.append(connection)
                    connection.start(queue: .main)
                    self.receive(connection, buffered: Data())
                    Task { @MainActor [weak self] in
                        try? await Task.sleep(for: .seconds(3))
                        guard let self, !self.authenticated.contains(ObjectIdentifier(connection)) else { return }
                        self.close(connection)
                    }
                }
            }
            server.stateUpdateHandler = { [weak ble] state in
                if case .failed(let error) = state {
                    Task { @MainActor in ble?.automationStatus = "Entrada local: \(error.localizedDescription)" }
                }
            }
            server.start(queue: .main)
        } catch { ble.automationStatus = "Entrada local: \(error.localizedDescription)" }
        watchdog = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self else { return }
                guard let ble = self.ble, ble.automaticEnabled else { self.lastTarget = nil; continue }
                if let last = self.lastTarget {
                    if Date().timeIntervalSince(last) > 0.65 {
                        self.lastTarget = nil
                        ble.stopAndCenter(pauseAutomatic: false)
                        ble.automationStatus = "Sin detección reciente: detenido"
                    } else {
                        ble.applyAutomaticTarget(pan: self.pan, tilt: self.tilt)
                    }
                }
            }
        }
    }
    private static func loadControlToken() throws -> String {
        let env = ProcessInfo.processInfo.environment
        let file = env["CERRITOS_CONTROL_TOKEN_FILE"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".cerritos/control-token")
        let token: String
        if let direct = env["CERRITOS_CONTROL_TOKEN"], !direct.isEmpty { token = direct }
        else {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true,
                                                     attributes: [.posixPermissions: 0o700])
            if !FileManager.default.fileExists(atPath: file.path) {
                let generated = (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "").lowercased()
                // Publicar completo, sin sobrescribir si otro auxiliar lo creó al mismo tiempo.
                let temporary = file.deletingLastPathComponent().appendingPathComponent("control-token." + UUID().uuidString)
                defer { try? FileManager.default.removeItem(at: temporary) }
                do {
                    try Data(generated.utf8).write(to: temporary, options: .withoutOverwriting)
                    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: temporary.path)
                    try FileManager.default.linkItem(at: temporary, to: file)
                } catch { if !FileManager.default.fileExists(atPath: file.path) { throw error } }
            }
            token = try String(contentsOf: file, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard token.range(of: "^[A-Za-z0-9_-]{32,256}$", options: .regularExpression) != nil else {
            throw NSError(domain: "CerritosControl", code: 1, userInfo: [NSLocalizedDescriptionKey: "Token de control inválido"])
        }
        return token
    }
    private func close(_ connection: NWConnection) {
        if authenticated.remove(ObjectIdentifier(connection)) != nil {
            lastTarget = nil
            ble?.stopAndCenter()
        }
        connection.cancel()
        connections.removeAll { $0 === connection }
    }
    private func receive(_ connection: NWConnection, buffered: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] data, _, complete, error in
            Task { @MainActor in
                guard let self else { return }
                var buffer = buffered
                if let data { buffer.append(data) }
                guard buffer.count <= 8192 else { self.close(connection); return }
                while let end = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<end]); buffer.removeSubrange(...end)
                    // HTTP y líneas inválidas cierran la conexión; nunca se busca JSON en su cuerpo.
                    guard line.count <= 4096 else { self.close(connection); return }
                    if !self.authenticated.contains(ObjectIdentifier(connection)) {
                        guard let auth = try? JSONDecoder().decode([String: String].self, from: line),
                              auth["auth"] == self.controlToken else { self.close(connection); return }
                        self.authenticated.insert(ObjectIdentifier(connection))
                        continue
                    }
                    guard let target = try? JSONDecoder().decode(Target.self, from: line),
                          target.pan.isFinite, target.tilt.isFinite else { self.close(connection); return }
                    if let ble = self.ble, ble.automaticEnabled, ble.protocolReady {
                        self.pan = ControlManual.milesimas(target.pan)
                        self.tilt = ControlManual.milesimas(target.tilt)
                        self.lastTarget = Date()
                        ble.automationStatus = "Seguimiento automático activo"
                    }
                }
                if complete || error != nil {
                    self.close(connection)
                } else { self.receive(connection, buffered: buffer) }
            }
        }
    }
}
