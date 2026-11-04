import Foundation
import Combine
import AppKit
import UniformTypeIdentifiers
import CoreBluetooth
import GameController
import IOKit.hid

struct PacketRecord: Identifiable {
    let id = UUID()
    let date: Date
    let hex: String
    let length: Int
}

@MainActor
final class BLEController: NSObject, ObservableObject {
    @Published var bluetoothState = "Iniciando Bluetooth…"
    @Published var peripherals: [CBPeripheral] = []
    @Published private var discoveredNames: [UUID: String] = [:]
    @Published var connectedName: String?
    @Published var connectionState = "Desconectado"
    @Published var services: [String] = []
    @Published var characteristics: [(service: String, uuid: String, properties: String)] = []
    @Published var records: [PacketRecord] = []
    @Published var packetCount = 0
    @Published var isScanning = false
    @Published var gamepadNames: [String] = []
    @Published var automaticEnabled = false {
        didSet { if !automaticEnabled && oldValue { stopAndCenter() } }
    }
    @Published var automationStatus = "Esperando detector local"
    private var automationBridge: AutomationBridge?
    private var stopTask: Task<Void, Never>?
    @Published var protocolReady = false
    @Published var motionStatus = "Movimiento bloqueado hasta completar conexión"
    @Published var joystickSpeed = 1.0
    @Published var smoothMotion = UserDefaults.standard.bool(forKey: "smoothMotion") {
        didSet {
            UserDefaults.standard.set(smoothMotion, forKey: "smoothMotion")
            guard !smoothMotion else { return }
            smoothMotionTask?.cancel()
            smoothMotionTask = nil
            commandedX = desiredX
            commandedY = desiredY
            if protocolReady { writeFrameDirect(x: commandedX, y: commandedY) }
        }
    }
    @Published var splitAnalogSticks = UserDefaults.standard.bool(forKey: "splitAnalogSticks") {
        didSet {
            UserDefaults.standard.set(splitAnalogSticks, forKey: "splitAnalogSticks")
            gamepadMotionTask?.cancel()
            gamepadMotionTask = nil
            hidMotionTask?.cancel()
            hidMotionTask = nil
            stopAndCenter()
        }
    }
    @Published var swapPhysicalAxes = UserDefaults.standard.object(forKey: "swapPhysicalAxes") == nil ? false : UserDefaults.standard.bool(forKey: "swapPhysicalAxes") {
        didSet { UserDefaults.standard.set(swapPhysicalAxes, forKey: "swapPhysicalAxes") }
    }
    @Published var invertPhysicalPan = UserDefaults.standard.object(forKey: "invertPhysicalPan") == nil ? true : UserDefaults.standard.bool(forKey: "invertPhysicalPan") {
        didSet { UserDefaults.standard.set(invertPhysicalPan, forKey: "invertPhysicalPan") }
    }
    @Published var invertPhysicalTilt = UserDefaults.standard.object(forKey: "invertPhysicalTilt") == nil ? true : UserDefaults.standard.bool(forKey: "invertPhysicalTilt") {
        didSet { UserDefaults.standard.set(invertPhysicalTilt, forKey: "invertPhysicalTilt") }
    }
    @Published var lastMotionCommand = "Sin comando de movimiento"
    /// Lectura de PAN reportada por el gimbal (valor 3 de la telemetría). Sirve para comprobar movimiento real.
    @Published var panReading: Int?

    private var central: CBCentralManager!
    private var target: CBPeripheral?
    private var notifyCharacteristic: CBCharacteristic?
    private var writeCharacteristic: CBCharacteristic?
    private var pendingWriteFrame: Data?
    private var handshakeTask: Task<Void, Never>?
    private var gamepadObserver: NSObjectProtocol?
    private var hidManager: IOHIDManager?
    private var gamepadMotionTask: Task<Void, Never>?
    private var hidMotionTask: Task<Void, Never>?
    private var smoothMotionTask: Task<Void, Never>?
    private var joystickMotionTask: Task<Void, Never>?
    private var keyboardMotionTask: Task<Void, Never>?
    private var keyboardEventMonitor: Any?
    private var keyboardFocusObserver: NSObjectProtocol?
    private var keyboardKeys: Set<UInt16> = []
    private var keyboardX = GimbalProtocol.center
    private var keyboardY = GimbalProtocol.center
    private var joystickX = 0
    private var joystickY = 0
    private var joystickInputRevision = 0
    private var hidGamepadNames: [String] = []
    private var hidAxisX = 0.0
    private var hidAxisY = 0.0
    private var hidAxisZ = 0.0
    private var hidAxisRX = 0.0
    private var hidAxisRY = 0.0
    private var hidAxisRZ = 0.0
    private var hidDpadX = 0.0
    private var hidDpadY = 0.0
    private var hidRightYUsage: UInt32 = 0x32
    private var usesGameControllerInput = false
    private var commandedX = GimbalProtocol.center
    private var commandedY = GimbalProtocol.center
    private var desiredX = GimbalProtocol.center
    private var desiredY = GimbalProtocol.center
    private var lastMotionTargetUpdate = Date.distantPast
    private var archivedRecords: [PacketRecord] = []

    override init() {
        super.init()
        central = CBCentralManager(delegate: self, queue: .main)
        automationBridge = AutomationBridge(ble: self)
        startGenericHIDInput()
        refreshControllers()
        keyboardEventMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp]) { [weak self] event in
            let keyCode = event.keyCode
            guard keyCode == 123 || keyCode == 124 || keyCode == 125 || keyCode == 126 else { return event }
            let pressed = event.type == .keyDown
            if pressed && event.isARepeat { return nil }
            Task { @MainActor in self?.handleArrowKey(keyCode, pressed: pressed) }
            return nil
        }
        keyboardFocusObserver = NotificationCenter.default.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let me = self else { return }
            Task { @MainActor in
                if me.automaticEnabled != true { me.stopAndCenter() }
            }
        }
        gamepadObserver = NotificationCenter.default.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak self] _ in
            guard let me = self else { return }
            Task { @MainActor in me.refreshControllers() }
        }
        NotificationCenter.default.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak self] _ in
            guard let me = self else { return }
            Task { @MainActor in
                me.gamepadMotionTask?.cancel()
                me.gamepadMotionTask = nil
                me.stopAndCenter()
                me.refreshControllers()
            }
        }
    }

    deinit {
        if let keyboardEventMonitor { NSEvent.removeMonitor(keyboardEventMonitor) }
        if let keyboardFocusObserver { NotificationCenter.default.removeObserver(keyboardFocusObserver) }
        if let hidManager {
            IOHIDManagerUnscheduleFromRunLoop(hidManager, CFRunLoopGetMain(), CFRunLoopMode.defaultMode.rawValue)
            IOHIDManagerClose(hidManager, IOOptionBits(kIOHIDOptionsTypeNone))
        }
    }

    func scan() {
        guard central.state == .poweredOn else { bluetoothState = "Activa Bluetooth en Ajustes del Sistema"; return }
        peripherals.removeAll()
        // A bonded gimbal can stop advertising while macOS is already connected to it.
        // Retrieve connected peripherals first so the user can still select it.
        for peripheral in central.retrieveConnectedPeripherals(withServices: [CBUUID(string: GimbalProtocol.service)]) {
            if let name = peripheral.name { discoveredNames[peripheral.identifier] = name }
            if !peripherals.contains(where: { $0.identifier == peripheral.identifier }) { peripherals.append(peripheral) }
        }
        isScanning = true
        central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    }

    func stopScan() { central.stopScan(); isScanning = false }

    func connect(_ peripheral: CBPeripheral) {
        stopScan()
        guard GimbalProtocol.isTOKQIM02(displayName(peripheral)) else {
            connectionState = "Dispositivo no identificado como TOKQI M02/M0X"
            return
        }
        if let current = target, current.identifier != peripheral.identifier {
            stopAndCenter()
            handshakeTask?.cancel()
            protocolReady = false
            central.cancelPeripheralConnection(current)
        }
        connectionState = "Conectando…"
        target = peripheral
        connectedName = nil
        services = []; characteristics = []; notifyCharacteristic = nil
        writeCharacteristic = nil; protocolReady = false
        lastMotionCommand = "Sin comando de movimiento"
        peripheral.delegate = self
        central.connect(peripheral, options: nil)
    }

    func displayName(_ peripheral: CBPeripheral) -> String {
        peripheral.name ?? discoveredNames[peripheral.identifier] ?? "Dispositivo sin nombre"
    }

    func applyAutomaticTarget(x: Int, y: Int) {
        guard automaticEnabled, protocolReady else { return }
        var pan = x - 128, tilt = y - 128
        if swapPhysicalAxes { swap(&pan, &tilt) }
        if invertPhysicalPan { pan = -pan }
        if invertPhysicalTilt { tilt = -tilt }
        setMotionTarget(x: 128 + pan, y: 128 + tilt)
    }

    func disconnect() {
        automaticEnabled = false
        guard let target else { return }
        central.cancelPeripheralConnection(target)
    }

    func steer(x: Int, y: Int) {
        if automaticEnabled { automaticEnabled = false }
        setMotionTarget(x: x, y: y)
    }

    /// Applies the physical stick's axis swap and direction corrections.
    func steerPhysicalController(x: Int, y: Int) {
        if automaticEnabled { automaticEnabled = false }
        var pan = x - GimbalProtocol.center
        var tilt = y - GimbalProtocol.center
        if swapPhysicalAxes { swap(&pan, &tilt) }
        if invertPhysicalPan { pan = -pan }
        if invertPhysicalTilt { tilt = -tilt }
        setMotionTarget(x: GimbalProtocol.center + pan, y: GimbalProtocol.center + tilt)
    }

    private func setMotionTarget(x: Int, y: Int) {
        stopTask?.cancel()
        stopTask = nil
        lastMotionTargetUpdate = Date()
        let requestedX = min(255, max(0, x))
        let requestedY = min(255, max(0, y))
        if smoothMotion {
            // Ignore 1-byte analog jitter while moving; preserve exact center
            // so release still uses the intended gentle stop ramp.
            if requestedX == GimbalProtocol.center || abs(requestedX - desiredX) >= 2 { desiredX = requestedX }
            if requestedY == GimbalProtocol.center || abs(requestedY - desiredY) >= 2 { desiredY = requestedY }
        } else {
            desiredX = requestedX
            desiredY = requestedY
        }
        guard protocolReady else { lastMotionCommand = "Protocolo no listo"; return }
        guard target != nil, writeCharacteristic != nil else { lastMotionCommand = "Sin conexión de escritura"; return }
        // Drop an older queued rate command. A stale BLE write arriving during
        // deceleration can briefly restore the previous speed and feel like a jerk.
        pendingWriteFrame = nil
        guard smoothMotion else {
            smoothMotionTask?.cancel()
            smoothMotionTask = nil
            commandedX = desiredX
            commandedY = desiredY
            writeFrameDirect(x: commandedX, y: commandedY)
            return
        }
        guard smoothMotionTask == nil else { return }
        smoothMotionTask = Task { @MainActor in
            while !Task.isCancelled, self.protocolReady {
                guard let peripheral = self.target, peripheral.canSendWriteWithoutResponse else {
                    try? await Task.sleep(nanoseconds: 5_000_000)
                    continue
                }
                let nextX = Self.approachMotion(self.commandedX, self.desiredX)
                let nextY = Self.approachMotion(self.commandedY, self.desiredY)
                // Keep a fixed BLE cadence even when the stick is held steady.
                // Avoids switching between ramp writes and 20 ms direct writes.
                self.writeFrameDirect(x: nextX, y: nextY)
                self.commandedX = nextX
                self.commandedY = nextY
                let isCenteredAndIdle = self.commandedX == GimbalProtocol.center
                    && self.commandedY == GimbalProtocol.center
                    && self.desiredX == GimbalProtocol.center
                    && self.desiredY == GimbalProtocol.center
                    && Date().timeIntervalSince(self.lastMotionTargetUpdate) > 0.12
                if isCenteredAndIdle { break }
                try? await Task.sleep(nanoseconds: 30_000_000)
            }
            self.smoothMotionTask = nil
            if !Task.isCancelled, self.protocolReady,
               (self.commandedX != self.desiredX || self.commandedY != self.desiredY) {
                self.setMotionTarget(x: self.desiredX, y: self.desiredY)
            }
        }
    }

    private static func approach(_ current: Int, _ target: Int, step: Int) -> Int {
        if current < target { return min(target, current + step) }
        if current > target { return max(target, current - step) }
        return current
    }

    /// Uses fine steps while moving so mid-stick adjustments stay even. On
    /// release, restore the original soft stop ramp (8 bytes every 30 ms).
    private static func approachMotion(_ current: Int, _ target: Int) -> Int {
        let error = abs(target - current)
        let step = target == GimbalProtocol.center
            ? 8
            : min(4, max(1, Int((Double(error) * 0.35).rounded(.up))))
        return approach(current, target, step: step)
    }

    private func writeFrameDirect(x: Int, y: Int) {
        guard protocolReady else { lastMotionCommand = "Protocolo no listo"; return }
        guard let target, let writeCharacteristic else { lastMotionCommand = "Sin conexión de escritura"; return }
        let frame = GimbalProtocol.stickFrame(x: x, y: y)
        guard target.canSendWriteWithoutResponse else {
            // Keep only the newest requested position so the control catches up
            // immediately when CoreBluetooth signals that the BLE queue is ready.
            pendingWriteFrame = frame
            lastMotionCommand = "Esperando canal BLE"
            return
        }
        pendingWriteFrame = nil
        target.writeValue(frame, for: writeCharacteristic, type: .withoutResponse)
        if x != GimbalProtocol.center || y != GimbalProtocol.center {
            lastMotionCommand = "TX PAN \(x) · TILT \(y)"
        }
    }

    /// Keep the velocity command flowing even when the mouse remains still while held.
    /// The M0X stick frame is a rate command, so a single frame is not a sustained move.
    func updateJoystick(x: Int, y: Int) {
        guard protocolReady else { return }
        keyboardMotionTask?.cancel()
        keyboardMotionTask = nil
        keyboardKeys.removeAll()
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        hidMotionTask?.cancel()
        hidMotionTask = nil
        joystickX = x
        joystickY = y
        joystickInputRevision &+= 1
        lastMotionCommand = "Entrada PAN \(x) · TILT \(y)"
        // Send each mouse/gamepad update immediately; the repeat loop below only
        // keeps the last rate command alive when the control is held still.
        steer(x: x, y: y)
        guard joystickMotionTask == nil else { return }
        joystickMotionTask = Task { @MainActor in
            var lastRevision = self.joystickInputRevision
            while !Task.isCancelled, self.protocolReady {
                try? await Task.sleep(nanoseconds: 20_000_000)
                guard !Task.isCancelled, self.protocolReady else { break }
                let revision = self.joystickInputRevision
                if revision == lastRevision {
                    self.steer(x: self.joystickX, y: self.joystickY)
                }
                lastRevision = revision
            }
            self.joystickMotionTask = nil
        }
    }

    private func handleArrowKey(_ keyCode: UInt16, pressed: Bool) {
        guard protocolReady else { return }
        if pressed { keyboardKeys.insert(keyCode) } else { keyboardKeys.remove(keyCode) }

        let horizontal = (keyboardKeys.contains(124) ? 1 : 0) - (keyboardKeys.contains(123) ? 1 : 0)
        let vertical = (keyboardKeys.contains(125) ? 1 : 0) - (keyboardKeys.contains(126) ? 1 : 0)
        guard horizontal != 0 || vertical != 0 else {
            keyboardMotionTask?.cancel()
            keyboardMotionTask = nil
            stopAndCenter()
            return
        }

        joystickMotionTask?.cancel()
        joystickMotionTask = nil
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        hidMotionTask?.cancel()
        hidMotionTask = nil

        let gain = 127.0 * joystickSpeed
        keyboardX = Int((Double(GimbalProtocol.center) - Double(horizontal) * gain).rounded())
        keyboardY = Int((Double(GimbalProtocol.center) - Double(vertical) * gain).rounded())
        lastMotionCommand = "Teclas · PAN \(keyboardX) · TILT \(keyboardY)"
        steer(x: keyboardX, y: keyboardY)

        guard keyboardMotionTask == nil else { return }
        keyboardMotionTask = Task { @MainActor in
            while !Task.isCancelled, self.protocolReady, !self.keyboardKeys.isEmpty {
                try? await Task.sleep(nanoseconds: 20_000_000)
                guard !Task.isCancelled, self.protocolReady, !self.keyboardKeys.isEmpty else { break }
                self.steer(x: self.keyboardX, y: self.keyboardY)
            }
            self.keyboardMotionTask = nil
            if !Task.isCancelled { self.stopAndCenter() }
        }
    }

    /// Sends a short, documented low-speed PAN command without depending on mouse drag events.
    func testPan() {
        guard protocolReady else { motionStatus = "Conecta el gimbal antes de probar"; return }
        joystickMotionTask?.cancel()
        joystickX = 138 // centro 128 + 10: dentro del rango que envió Gimbal Show (112...145)
        joystickY = GimbalProtocol.center
        let before = panReading
        motionStatus = "Prueba PAN en curso…"
        joystickMotionTask = Task { @MainActor in
            for _ in 0..<30 {
                self.steer(x: self.joystickX, y: self.joystickY)
                try? await Task.sleep(nanoseconds: 42_000_000)
            }
            self.joystickMotionTask = nil
            self.stopAndCenter()
            try? await Task.sleep(nanoseconds: 700_000_000)
            if let before, let after = self.panReading {
                let moved = abs(after - before) >= 8
                self.motionStatus = moved ? "MOVIMIENTO DETECTADO · PAN \(before) → \(after)" : "Sin movimiento · PAN \(before) → \(after)"
            } else {
                self.motionStatus = "Prueba enviada, sin lectura de PAN para comparar"
            }
        }
    }

    /// Sends a short, low-speed TILT-only command using the same captured frame format.
    func testTilt() {
        guard protocolReady else { motionStatus = "Conecta el gimbal antes de probar"; return }
        joystickMotionTask?.cancel()
        joystickX = GimbalProtocol.center
        joystickY = 138
        motionStatus = "Prueba TILT en curso…"
        joystickMotionTask = Task { @MainActor in
            for _ in 0..<30 {
                self.steer(x: self.joystickX, y: self.joystickY)
                try? await Task.sleep(nanoseconds: 42_000_000)
            }
            self.joystickMotionTask = nil
            self.stopAndCenter()
            try? await Task.sleep(nanoseconds: 700_000_000)
            self.motionStatus = "Prueba TILT finalizada · centrado"
        }
    }

    func stopAndCenter(pauseAutomatic: Bool = true) {
        if pauseAutomatic && automaticEnabled { automaticEnabled = false; return }
        joystickMotionTask?.cancel()
        joystickMotionTask = nil
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        hidMotionTask?.cancel()
        hidMotionTask = nil
        keyboardMotionTask?.cancel()
        keyboardMotionTask = nil
        keyboardKeys.removeAll()
        joystickX = GimbalProtocol.center
        joystickY = GimbalProtocol.center
        guard protocolReady else { return }
        motionStatus = "Deteniendo y centrando…"
        setMotionTarget(x: GimbalProtocol.center, y: GimbalProtocol.center)
        stopTask?.cancel()
        stopTask = Task { @MainActor in
            while self.smoothMotionTask != nil, !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000)
            }
            for _ in 0..<3 {
                guard !Task.isCancelled else { return }
                self.writeFrameDirect(x: GimbalProtocol.center, y: GimbalProtocol.center)
                try? await Task.sleep(nanoseconds: 45_000_000)
            }
            self.motionStatus = "Centrado"
        }
    }

    private func beginHandshake() {
        protocolReady = false
        motionStatus = "Estableciendo protocolo M0X…"
        handshakeTask?.cancel()
        handshakeTask = Task { @MainActor in
            for attempt in 0..<20 {
                if Task.isCancelled || self.protocolReady { return }
                guard let target = self.target, let writeCharacteristic = self.writeCharacteristic else { return }
                let frame = attempt.isMultiple(of: 2) ? GimbalProtocol.handshakeWrapped : GimbalProtocol.handshakeRaw
                if target.canSendWriteWithoutResponse {
                    target.writeValue(frame, for: writeCharacteristic, type: .withoutResponse)
                }
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
            self.motionStatus = "Sin respuesta al inicio del protocolo"
        }
    }

    func reconnect() {
        if let target { connect(target) } else { scan() }
    }

    func clearLog() {
        records.removeAll()
        archivedRecords.removeAll()
        packetCount = 0
    }

    func export(_ format: String) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "TOKQI-paquetes-\(Self.fileDate()).\(format.lowercased())"
        panel.allowedContentTypes = format == "CSV" ? [.commaSeparatedText] : [.plainText]
        panel.begin { [weak self] response in
            guard response == .OK, let url = panel.url, let self else { return }
            let content: String
            if format == "CSV" {
                content = "timestamp,hex,length\n" + self.archivedRecords.map { "\(Self.iso($0.date)),\"\($0.hex)\",\($0.length)" }.joined(separator: "\n")
            } else {
                content = self.archivedRecords.map { "\(Self.iso($0.date))  [\($0.length) bytes]  \($0.hex)" }.joined(separator: "\n")
            }
            try? content.write(to: url, atomically: true, encoding: .utf8)
        }
    }

    private func refreshControllers() {
        let list = GCController.controllers()
        usesGameControllerInput = list.contains { $0.extendedGamepad != nil }
        gamepadNames = list.map { $0.vendorName ?? "Mando" } + hidGamepadNames
        if usesGameControllerInput {
            hidMotionTask?.cancel()
            hidMotionTask = nil
        }
        if let controller = list.first, let pad = controller.extendedGamepad {
            pad.valueChangedHandler = { [weak self, weak pad] _, _ in
                guard let self else { return }
                guard let pad else { return }
                Task { @MainActor in
                    let (rawX, rawY) = self.physicalAxes(for: pad)
                    guard self.protocolReady, hypot(rawX, rawY) > 0.05 else {
                        self.gamepadMotionTask?.cancel()
                        self.gamepadMotionTask = nil
                        self.stopAndCenter()
                        return
                    }
                    self.keyboardMotionTask?.cancel()
                    self.keyboardMotionTask = nil
                    self.keyboardKeys.removeAll()
                    self.joystickMotionTask?.cancel()
                    self.joystickMotionTask = nil
                    self.hidMotionTask?.cancel()
                    self.hidMotionTask = nil
                    guard self.gamepadMotionTask == nil else { return }
                    self.gamepadMotionTask = Task { @MainActor in
                        while !Task.isCancelled, self.protocolReady {
                            let (rawX, rawY) = self.physicalAxes(for: pad)
                            if hypot(rawX, rawY) <= 0.05 { break }
                            let currentX = self.progressiveAxis(rawX)
                            let currentY = self.progressiveAxis(rawY)
                            let gain = 127.0 * self.joystickSpeed
                            let outputX = Int((Double(GimbalProtocol.center) + currentX * gain).rounded())
                            let outputY = Int((Double(GimbalProtocol.center) + currentY * gain).rounded())
                            self.steerPhysicalController(x: outputX, y: outputY)
                            try? await Task.sleep(nanoseconds: 20_000_000)
                        }
                        if !Task.isCancelled {
                            self.gamepadMotionTask = nil
                            self.stopAndCenter()
                        }
                    }
                }
            }
        }
    }

    private func physicalAxes(for pad: GCExtendedGamepad) -> (Double, Double) {
        let leftX = Double(pad.leftThumbstick.xAxis.value)
        let leftY = Double(pad.leftThumbstick.yAxis.value)
        let rightY = Double(pad.rightThumbstick.yAxis.value)
        let dpadX = Double(pad.dpad.xAxis.value)
        let dpadY = Double(pad.dpad.yAxis.value)
        let x = abs(dpadX) > 0.05 ? dpadX : leftX
        let y = splitAnalogSticks
            ? (abs(dpadY) > 0.05 ? dpadY : rightY)
            : (abs(dpadY) > 0.05 ? dpadY : leftY)
        return (x, y)
    }

    /// Removes the stick's center noise, then scales the remaining travel
    /// linearly: small deflections stay slow and full deflection reaches max speed.
    private func progressiveAxis(_ value: Double) -> Double {
        let deadZone = 0.05
        let magnitude = abs(value)
        guard magnitude > deadZone else { return 0 }
        let linear = (magnitude - deadZone) / (1 - deadZone)
        let scaled = linear * linear
        return value < 0 ? -scaled : scaled
    }

    /// Reads standard USB HID joystick/gamepad axes when macOS does not expose
    /// the device through GameController (common with inexpensive USB sticks).
    private func startGenericHIDInput() {
        let manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
        let matches: [[String: Any]] = [0x04, 0x05].map { usage in
            [kIOHIDDeviceUsagePageKey as String: 0x01,
             kIOHIDDeviceUsageKey as String: usage]
        }
        IOHIDManagerSetDeviceMatchingMultiple(manager, matches as CFArray)
        let context = UnsafeMutableRawPointer(Unmanaged.passUnretained(self).toOpaque())
        IOHIDManagerRegisterInputValueCallback(manager, { context, result, _, value in
            guard result == kIOReturnSuccess, let context else { return }
            let element = IOHIDValueGetElement(value)
            guard IOHIDElementGetUsagePage(element) == 0x01 else { return }
            let usage = IOHIDElementGetUsage(element)
            guard (0x30...0x35).contains(usage) || usage == 0x39 else { return } // axes or D-pad hat
            let rawValue = IOHIDValueGetIntegerValue(value)
            let minimum = IOHIDElementGetLogicalMin(element)
            let maximum = IOHIDElementGetLogicalMax(element)
            guard maximum > minimum else { return }
            let controller = Unmanaged<BLEController>.fromOpaque(context).takeUnretainedValue()
            Task { @MainActor in
                controller.handleGenericHIDAxis(usage: usage, value: rawValue, minimum: minimum, maximum: maximum)
            }
        }, context)
        IOHIDManagerScheduleWithRunLoop(manager, CFRunLoopGetMain(), CFRunLoopMode.defaultMode.rawValue)
        guard IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone)) == kIOReturnSuccess else { return }
        hidManager = manager
        if let devices = IOHIDManagerCopyDevices(manager), CFSetGetCount(devices) > 0 {
            hidGamepadNames = ["USB Gamepad (HID)"]
            if let hidDevices = devices as? Set<IOHIDDevice>,
               let device = hidDevices.first,
               let elements = IOHIDDeviceCopyMatchingElements(device, nil, IOOptionBits(kIOHIDOptionsTypeNone)) as? [IOHIDElement] {
                let usages = Set(elements.filter { IOHIDElementGetUsagePage($0) == 0x01 }.map { IOHIDElementGetUsage($0) })
                // On the connected USB Gamepad, Rz follows the stick's horizontal
                // movement; Z is its vertical movement. Prefer Z for right-stick Y.
                hidRightYUsage = [UInt32(0x32), 0x34, 0x35].first(where: { usages.contains($0) }) ?? 0x32
            }
            refreshControllers()
        }
    }

    private func handleGenericHIDAxis(usage: UInt32, value: Int, minimum: Int, maximum: Int) {
        // Prefer GameController's semantic stick axes when macOS exposes this
        // device there. Reading both APIs at once can let the raw HID X axis
        // overwrite the correctly mapped vertical TILT input.
        guard !usesGameControllerInput || usage == 0x39 else { return }
        if usage == 0x39 {
            switch value - minimum {
            case 0: hidDpadX = 0; hidDpadY = 1
            case 1: hidDpadX = 1; hidDpadY = 1
            case 2: hidDpadX = 1; hidDpadY = 0
            case 3: hidDpadX = 1; hidDpadY = -1
            case 4: hidDpadX = 0; hidDpadY = -1
            case 5: hidDpadX = -1; hidDpadY = -1
            case 6: hidDpadX = -1; hidDpadY = 0
            case 7: hidDpadX = -1; hidDpadY = 1
            default: hidDpadX = 0; hidDpadY = 0
            }
            hidAxisX = hidDpadX
            hidAxisY = hidDpadY
        }
        let normalized = max(-1.0, min(1.0, 2.0 * Double(value - minimum) / Double(maximum - minimum) - 1.0))
        if usage != 0x39 { switch usage {
        case 0x30: hidAxisX = normalized
        case 0x31: hidAxisY = normalized
        case 0x32: hidAxisZ = normalized
        case 0x33: hidAxisRX = normalized
        case 0x34: hidAxisRY = normalized
        case 0x35: hidAxisRZ = normalized
        default: return
        } }
        let (activeX, activeY) = activeHIDAxes()
        guard hypot(activeX, activeY) > 0.05 else {
            if hidMotionTask != nil {
                hidMotionTask?.cancel()
                hidMotionTask = nil
                stopAndCenter()
            }
            return
        }
        guard protocolReady else { return }
        joystickMotionTask?.cancel()
        joystickMotionTask = nil
        keyboardMotionTask?.cancel()
        keyboardMotionTask = nil
        keyboardKeys.removeAll()
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        guard hidMotionTask == nil else { return }
        hidMotionTask = Task { @MainActor in
            while !Task.isCancelled, self.protocolReady {
                let (rawX, rawY) = self.activeHIDAxes()
                guard hypot(rawX, rawY) > 0.05 else { break }
                let xAxis = self.progressiveAxis(rawX)
                let yAxis = self.progressiveAxis(rawY)
                let gain = 127.0 * self.joystickSpeed
                let x = Int((Double(GimbalProtocol.center) + xAxis * gain).rounded())
                let y = Int((Double(GimbalProtocol.center) + yAxis * gain).rounded())
                self.steerPhysicalController(x: x, y: y)
                try? await Task.sleep(nanoseconds: 20_000_000)
            }
            self.hidMotionTask = nil
            if !Task.isCancelled { self.stopAndCenter() }
        }
    }

    private func activeHIDAxes() -> (Double, Double) {
        if abs(hidDpadX) > 0.05 || abs(hidDpadY) > 0.05 { return (hidDpadX, hidDpadY) }
        let rightY: Double
        switch hidRightYUsage {
        case 0x35: rightY = hidAxisRZ
        case 0x32: rightY = hidAxisZ
        default: rightY = hidAxisRY
        }
        return (hidAxisX, splitAnalogSticks ? rightY : hidAxisY)
    }

    private func add(_ data: Data) {
        let hex = data.map { String(format: "%02X", $0) }.joined(separator: " ")
        let record = PacketRecord(date: Date(), hex: hex, length: data.count)
        packetCount += 1
        archivedRecords.append(record)
        if archivedRecords.count > 5000 { archivedRecords.removeFirst(archivedRecords.count - 5000) }
        records.append(record)
        if records.count > 120 { records.removeFirst(records.count - 120) }
        let raw = [UInt8](data)
        if raw.count >= 14, raw[0] == 0x02, raw[1] == 0x08, raw[3] == 0x84, raw[5] == 0x01 {
            panReading = Int(Int16(bitPattern: UInt16(raw[10]) | (UInt16(raw[11]) << 8)))
        }
        if !protocolReady, GimbalProtocol.containsDeviceInfoPacket(data) {
            protocolReady = true
            motionStatus = "Datos M0X recibidos · enlace BLE activo"
            handshakeTask?.cancel()
        }
    }

    static func iso(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter(); formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return formatter.string(from: date)
    }
    private static func fileDate() -> String {
        let f = DateFormatter(); f.dateFormat = "yyyyMMdd-HHmmss"; return f.string(from: Date())
    }
}

extension BLEController {
    nonisolated func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        Task { @MainActor in
            guard peripheral.identifier == self.target?.identifier,
                  let frame = self.pendingWriteFrame,
                  let writeCharacteristic = self.writeCharacteristic,
                  peripheral.canSendWriteWithoutResponse else { return }
            self.pendingWriteFrame = nil
            peripheral.writeValue(frame, for: writeCharacteristic, type: .withoutResponse)
        }
    }
}

extension BLEController: CBCentralManagerDelegate {
    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
        Task { @MainActor in
            switch central.state {
            case .poweredOn: self.bluetoothState = "Bluetooth listo"
            case .poweredOff: self.bluetoothState = "Bluetooth apagado"
            case .unauthorized: self.bluetoothState = "Permiso Bluetooth denegado"
            case .unsupported: self.bluetoothState = "BLE no compatible"
            case .resetting: self.bluetoothState = "Restableciendo Bluetooth…"
            default: self.bluetoothState = "Estado Bluetooth desconocido"
            }
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let advertisedName = advertisementData[CBAdvertisementDataLocalNameKey] as? String
        Task { @MainActor in
            if let advertisedName { self.discoveredNames[peripheral.identifier] = advertisedName }
            guard !self.peripherals.contains(where: { $0.identifier == peripheral.identifier }) else { return }
            self.peripherals.append(peripheral)
            self.peripherals.sort { self.displayName($0) < self.displayName($1) }
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            self.target = peripheral
            self.connectedName = self.displayName(peripheral)
            self.connectionState = "Conectado"
            self.services = []; self.characteristics = []; self.notifyCharacteristic = nil
            self.automaticEnabled = false
            self.writeCharacteristic = nil; self.protocolReady = false
            peripheral.discoverServices(nil)
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            self.connectionState = "Error al conectar: \(error?.localizedDescription ?? "desconocido")"
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            self.connectionState = error.map { "Desconectado: \($0.localizedDescription)" } ?? "Desconectado"
            self.connectedName = nil; self.notifyCharacteristic = nil
            self.writeCharacteristic = nil; self.protocolReady = false
            self.handshakeTask?.cancel()
        }
    }
}

extension BLEController: CBPeripheralDelegate {
    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            guard let list = peripheral.services else { return }
            self.services = list.map { $0.uuid.uuidString }
            list.forEach { peripheral.discoverCharacteristics(nil, for: $0) }
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            for characteristic in service.characteristics ?? [] {
                let p = characteristic.properties
                var labels: [String] = []
                if p.contains(.read) { labels.append("Read") }
                if p.contains(.write) { labels.append("Write") }
                if p.contains(.writeWithoutResponse) { labels.append("Write Without Response") }
                if p.contains(.notify) { labels.append("Notify") }
                if p.contains(.indicate) { labels.append("Indicate") }
                self.characteristics.append((service.uuid.uuidString, characteristic.uuid.uuidString, labels.joined(separator: ", ")))
                if characteristic.uuid.uuidString.uppercased() == "FFE2", (p.contains(.notify) || p.contains(.indicate)) {
                    self.notifyCharacteristic = characteristic
                    peripheral.setNotifyValue(true, for: characteristic)
                }
                if characteristic.uuid.uuidString.uppercased() == "FFE1", p.contains(.writeWithoutResponse) {
                    self.writeCharacteristic = characteristic
                }
                if p.contains(.read) { peripheral.readValue(for: characteristic) }
            }
            if self.writeCharacteristic != nil && self.notifyCharacteristic != nil { self.beginHandshake() }
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard let data = characteristic.value else { return }
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            self.add(data)
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        Task { @MainActor in
            guard self.target?.identifier == peripheral.identifier else { return }
            if let error { self.connectionState = "Notificación BLE: \(error.localizedDescription)" }
        }
    }
}
