import Foundation
import Network

/// Entrada local de velocidades. No recibe video ni controla el enlace BLE.
@MainActor
final class AutomationBridge {
    private weak var ble: BLEController?
    private var listener: NWListener?
    private var connections: [NWConnection] = []
    private var watchdog: Task<Void, Never>?
    private var lastTarget: Date?
    private var pan = 128
    private var tilt = 128
    private struct Target: Decodable { let pan: Double; let tilt: Double }

    init(ble: BLEController) {
        self.ble = ble
        do {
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
                try? await Task.sleep(nanoseconds: 50_000_000)
                guard let self else { return }
                guard let ble = self.ble, ble.automaticEnabled else { self.lastTarget = nil; continue }
                if let last = self.lastTarget {
                    if Date().timeIntervalSince(last) > 0.65 {
                        self.lastTarget = nil
                        ble.stopAndCenter(pauseAutomatic: false)
                        ble.automationStatus = "Sin detección reciente: detenido"
                    } else {
                        ble.applyAutomaticTarget(x: self.pan, y: self.tilt)
                    }
                }
            }
        }
    }
    private func receive(_ connection: NWConnection, buffered: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] data, _, complete, error in
            Task { @MainActor in
                guard let self else { return }
                var buffer = buffered
                if let data { buffer.append(data) }
                guard buffer.count <= 8192 else { connection.cancel(); return }
                while let end = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<end]); buffer.removeSubrange(...end)
                    if let target = try? JSONDecoder().decode(Target.self, from: line),
                       target.pan.isFinite, target.tilt.isFinite,
                       let ble = self.ble, ble.automaticEnabled, ble.protocolReady {
                        self.pan = 128 + Int(max(-1, min(1, target.pan)) * 24)
                        self.tilt = 128 + Int(max(-1, min(1, target.tilt)) * 18)
                        self.lastTarget = Date()
                        ble.automationStatus = "Seguimiento automático activo"
                    }
                }
                if complete || error != nil {
                    self.lastTarget = nil
                    self.ble?.stopAndCenter()
                    connection.cancel()
                    self.connections.removeAll { $0 === connection }
                } else { self.receive(connection, buffered: buffer) }
            }
        }
    }
}
