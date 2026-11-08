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

/// Bluetooth del gimbal TOKQI y todas las entradas (mouse, flechas, mandos GameController/HID, entrada externa 8766 y
/// modo autónomo con detector). Todas las órdenes pasan por el mismo `MandoGimbal` de Cerritos Cámara (GimbalMando.swift):
/// un solo límite de velocidad máxima, una sola escala del stick, un solo seguro de 300 ms y un solo DETENER.
/// Unidades internas: milésimas (-1000..1000), ver ControlManual.swift.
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
    /// Entrada externa de velocidades (127.0.0.1:8766, AutomationBridge). Excluye al modo autónomo propio.
    @Published var automaticEnabled = false {
        didSet {
            if automaticEnabled && modoAutonomo { modoAutonomo = false }
            if !automaticEnabled && oldValue { stopAndCenter() }
        }
    }
    @Published var automationStatus = "Esperando detector local"
    private var automationBridge: AutomationBridge?
    private var stopTask: Task<Void, Never>?
    @Published var protocolReady = false
    @Published var motionStatus = "Movimiento bloqueado hasta completar conexión"
    @Published var smoothMotion = UserDefaults.standard.bool(forKey: "smoothMotion") {
        didSet {
            UserDefaults.standard.set(smoothMotion, forKey: "smoothMotion")
            guard !smoothMotion else { return }
            smoothMotionTask?.cancel()
            smoothMotionTask = nil
            commandedPan = desiredPan
            commandedTilt = desiredTilt
            if protocolReady { emitir(pan: commandedPan, tilt: commandedTilt) }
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

    // MARK: velocidad máxima y escala (como Ajustes de Cerritos Cámara; mismas claves de UserDefaults)
    /// "Velocidad máxima de giro" (0,1..1): límite de todas las órdenes; nunca supera la escala del stick.
    @Published var maxPan = ControlManual.limitarMaximo(UserDefaults.standard.object(forKey: "gimbalMaxPan") as? Double) {
        didSet {
            let v = ControlManual.limitarMaximo(maxPan)
            if v != maxPan { maxPan = v }
            UserDefaults.standard.set(v, forKey: "gimbalMaxPan")
            mando.maxPan = v
        }
    }
    /// "Velocidad máxima arriba/abajo" (0,1..1).
    @Published var maxTilt = ControlManual.limitarMaximo(UserDefaults.standard.object(forKey: "gimbalMaxTilt") as? Double) {
        didSet {
            let v = ControlManual.limitarMaximo(maxTilt)
            if v != maxTilt { maxTilt = v }
            UserDefaults.standard.set(v, forKey: "gimbalMaxTilt")
            mando.maxTilt = v
        }
    }
    /// Escala del stick PAN (bytes sobre 128 a fondo). 24 = máximo probado; hasta 100 (gimbal_config "escala").
    @Published var escalaPan = MandoGimbal.limitarEscala(UserDefaults.standard.object(forKey: "gimbalEscalaPan") as? Double,
                                                         defecto: MandoGimbal.escalaPan) {
        didSet {
            let v = MandoGimbal.limitarEscala(escalaPan, defecto: MandoGimbal.escalaPan)
            if v != escalaPan { escalaPan = v }
            UserDefaults.standard.set(v, forKey: "gimbalEscalaPan")
            mando.escalaPanActual = v
        }
    }
    /// Escala del stick TILT. 18 = máximo probado.
    @Published var escalaTilt = MandoGimbal.limitarEscala(UserDefaults.standard.object(forKey: "gimbalEscalaTilt") as? Double,
                                                          defecto: MandoGimbal.escalaTilt) {
        didSet {
            let v = MandoGimbal.limitarEscala(escalaTilt, defecto: MandoGimbal.escalaTilt)
            if v != escalaTilt { escalaTilt = v }
            UserDefaults.standard.set(v, forKey: "gimbalEscalaTilt")
            mando.escalaTiltActual = v
        }
    }

    // MARK: modo autónomo (detector Nano 2.0 / Medium + seguidor Suave del iPhone)
    /// Manual / Autónomo. No se guarda: la app siempre abre en Manual.
    @Published var modoAutonomo = false {
        didSet { if modoAutonomo != oldValue { cambioModoAutonomo() } }
    }
    /// Gimbal montado al revés para el autónomo (solo cambia lo que sale, no lo que cree el seguidor).
    @Published var invertirAutoPan = UserDefaults.standard.bool(forKey: "autonomoInvertirPan") {
        didSet { UserDefaults.standard.set(invertirAutoPan, forKey: "autonomoInvertirPan"); seguidor.reiniciar() }
    }
    @Published var invertirAutoTilt = UserDefaults.standard.bool(forKey: "autonomoInvertirTilt") {
        didSet { UserDefaults.standard.set(invertirAutoTilt, forKey: "autonomoInvertirTilt"); seguidor.reiniciar() }
    }
    /// DETENER enganchado (botón rojo o Espacio): quieto hasta Reanudar, también para el autónomo y la entrada externa.
    @Published private(set) var detenido = false
    /// Quién manda ahora (texto para la pantalla).
    @Published private(set) var origenControl = "Manual"
    /// Video y detector del autónomo.
    let vision = VisionAutonoma()

    private var mando = MandoGimbal()
    private let seguidor = SeguidorSuave()
    private var autonomoActivo = false
    private var horaManual = -Double.infinity      // última entrada manual que mueve
    private var ultimaEscritura = -Double.infinity
    private var ultimaSalidaMovia = false
    private var quietosPendientes = 0              // tramas quietas que faltan después de moverse
    private var tickTask: Task<Void, Never>?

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
    private var keyboardPan = 0
    private var keyboardTilt = 0
    private var joystickPan = 0
    private var joystickTilt = 0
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
    private var commandedPan = 0
    private var commandedTilt = 0
    private var desiredPan = 0
    private var desiredTilt = 0
    private var lastMotionTargetUpdate = Date.distantPast
    private var archivedRecords: [PacketRecord] = []

    override init() {
        super.init()
        mando.maxPan = maxPan
        mando.maxTilt = maxTilt
        mando.escalaPanActual = escalaPan
        mando.escalaTiltActual = escalaTilt
        central = CBCentralManager(delegate: self, queue: .main)
        automationBridge = AutomationBridge(ble: self)
        vision.alDetectar = { [weak self] pelotas, pies, t in
            self?.observarDetecciones(pelotas: pelotas, pies: pies, t: t)
        }
        startGenericHIDInput()
        refreshControllers()
        keyboardEventMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp]) { [weak self] event in
            let keyCode = event.keyCode
            // Espacio (DETENER / REANUDAR) lo toma el botón DETENER con .keyboardShortcut(.space) en ContentView.
            guard keyCode == 123 || keyCode == 124 || keyCode == 125 || keyCode == 126 else { return event }
            let pressed = event.type == .keyDown
            if pressed && event.isARepeat { return nil }
            Task { @MainActor in self?.handleArrowKey(keyCode, pressed: pressed) }
            return nil
        }
        keyboardFocusObserver = NotificationCenter.default.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                // Sin foco no llegan las teclas al soltar: se frena el manual (el autónomo sigue, si está mandando).
                if self?.automaticEnabled != true { self?.stopAndCenter() }
            }
        }
        gamepadObserver = NotificationCenter.default.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.refreshControllers() }
        }
        NotificationCenter.default.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                self?.gamepadMotionTask?.cancel()
                self?.gamepadMotionTask = nil
                self?.stopAndCenter()
                self?.refreshControllers()
            }
        }
        iniciarTick()
    }

    deinit {
        if let keyboardEventMonitor { NSEvent.removeMonitor(keyboardEventMonitor) }
        if let keyboardFocusObserver { NotificationCenter.default.removeObserver(keyboardFocusObserver) }
        if let hidManager {
            IOHIDManagerUnscheduleFromRunLoop(hidManager, CFRunLoopGetMain(), CFRunLoopMode.defaultMode.rawValue)
            IOHIDManagerClose(hidManager, IOOptionBits(kIOHIDOptionsTypeNone))
        }
    }

    private static func ahora() -> Double { ProcessInfo.processInfo.systemUptime }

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

    /// Entrada externa (AutomationBridge, 127.0.0.1:8766), en milésimas. Usa las correcciones del mando físico, como antes.
    func applyAutomaticTarget(pan: Int, tilt: Int) {
        guard automaticEnabled, protocolReady else { return }
        let c = ControlManual.corregirEjes(pan: pan, tilt: tilt, intercambiar: swapPhysicalAxes,
                                           invertirPan: invertPhysicalPan, invertirTilt: invertPhysicalTilt)
        setMotionTarget(pan: c.pan, tilt: c.tilt)
    }

    func disconnect() {
        automaticEnabled = false
        guard let target else { return }
        central.cancelPeripheralConnection(target)
    }

    /// Entrada manual de la pantalla (mouse, flechas, pruebas), en milésimas. Siempre toma el control.
    func steer(pan: Int, tilt: Int) {
        if automaticEnabled { automaticEnabled = false }
        tomarManual(pan: pan, tilt: tilt)
        setMotionTarget(pan: pan, tilt: tilt)
    }

    /// Mando físico: aplica el intercambio de ejes y las inversiones de Ajustes del mando.
    func steerPhysicalController(pan: Int, tilt: Int) {
        if automaticEnabled { automaticEnabled = false }
        let c = ControlManual.corregirEjes(pan: pan, tilt: tilt, intercambiar: swapPhysicalAxes,
                                           invertirPan: invertPhysicalPan, invertirTilt: invertPhysicalTilt)
        tomarManual(pan: c.pan, tilt: c.tilt)
        setMotionTarget(pan: c.pan, tilt: c.tilt)
    }

    /// El manual gana: una orden que mueve suspende el autónomo hasta `ControlManual.manualGana` s después de soltar.
    private func tomarManual(pan: Int, tilt: Int) {
        guard pan != 0 || tilt != 0 else { return }
        horaManual = Self.ahora()
        if autonomoActivo {
            autonomoActivo = false
            seguidor.reiniciar()
        }
    }

    private func setMotionTarget(pan: Int, tilt: Int) {
        stopTask?.cancel()
        stopTask = nil
        lastMotionTargetUpdate = Date()
        let requestedPan = max(-1000, min(1000, pan))
        let requestedTilt = max(-1000, min(1000, tilt))
        if smoothMotion {
            // Ignore 1-byte analog jitter while moving; preserve exact center
            // so release still uses the intended gentle stop ramp.
            if requestedPan == 0 || abs(requestedPan - desiredPan) >= ControlManual.ruidoSuave { desiredPan = requestedPan }
            if requestedTilt == 0 || abs(requestedTilt - desiredTilt) >= ControlManual.ruidoSuave { desiredTilt = requestedTilt }
        } else {
            desiredPan = requestedPan
            desiredTilt = requestedTilt
        }
        guard protocolReady else { lastMotionCommand = "Protocolo no listo"; return }
        guard target != nil, writeCharacteristic != nil else { lastMotionCommand = "Sin conexión de escritura"; return }
        // Drop an older queued rate command. A stale BLE write arriving during
        // deceleration can briefly restore the previous speed and feel like a jerk.
        pendingWriteFrame = nil
        guard smoothMotion else {
            smoothMotionTask?.cancel()
            smoothMotionTask = nil
            commandedPan = desiredPan
            commandedTilt = desiredTilt
            emitir(pan: commandedPan, tilt: commandedTilt)
            return
        }
        guard smoothMotionTask == nil else { return }
        smoothMotionTask = Task { @MainActor in
            while !Task.isCancelled, self.protocolReady {
                guard let peripheral = self.target, peripheral.canSendWriteWithoutResponse else {
                    try? await Task.sleep(for: .milliseconds(5))
                    continue
                }
                let nextPan = ControlManual.acercar(self.commandedPan, self.desiredPan)
                let nextTilt = ControlManual.acercar(self.commandedTilt, self.desiredTilt)
                // Keep a fixed BLE cadence even when the stick is held steady.
                // Avoids switching between ramp writes and 20 ms direct writes.
                self.emitir(pan: nextPan, tilt: nextTilt)
                self.commandedPan = nextPan
                self.commandedTilt = nextTilt
                let isCenteredAndIdle = self.commandedPan == 0 && self.commandedTilt == 0
                    && self.desiredPan == 0 && self.desiredTilt == 0
                    && Date().timeIntervalSince(self.lastMotionTargetUpdate) > 0.12
                if isCenteredAndIdle { break }
                try? await Task.sleep(for: .milliseconds(30))
            }
            self.smoothMotionTask = nil
            if !Task.isCancelled, self.protocolReady,
               (self.commandedPan != self.desiredPan || self.commandedTilt != self.desiredTilt) {
                self.setMotionTarget(pan: self.desiredPan, tilt: self.desiredTilt)
            }
        }
    }

    /// Orden manual (o de la entrada externa) hacia el gimbal: pasa por MandoGimbal (límite, seguro de 300 ms, DETENER).
    /// Con el autónomo mandando, un "quieto" manual (ruido del mando, soltar) no lo pisa: solo una orden que mueve
    /// toma el control (tomarManual).
    private func emitir(pan: Int, tilt: Int) {
        if autonomoActivo && pan == 0 && tilt == 0 { return }
        let ahora = Self.ahora()
        mando.ordenLocal(pan: pan, tilt: tilt, ahora: ahora)
        escribirSalida(ahora: ahora)
    }

    /// Escribe lo que MandoGimbal deja salir ahora (con el seguro, el límite y DETENER) y se lo cuenta al seguidor.
    @discardableResult
    private func escribirSalida(ahora: Double) -> Bool {
        let s = mando.salida(ahora: ahora)
        let enviada = writeFrame(mando.tramaActual(pan: s.pan, tilt: s.tilt), pan: s.pan, tilt: s.tilt)
        ultimaEscritura = ahora
        let mueve = s.pan != 0 || s.tilt != 0
        if mueve { quietosPendientes = 3 } else if quietosPendientes > 0 { quietosPendientes -= 1 }
        ultimaSalidaMovia = mueve
        // El seguidor descuenta el giro que de verdad salió, en sus propios ejes (sin la inversión del autónomo).
        let r = ControlManual.ordenAutonoma(pan: enviada ? Double(s.pan) / 1000 : 0, tilt: enviada ? Double(s.tilt) / 1000 : 0,
                                            invertirPan: invertirAutoPan, invertirTilt: invertirAutoTilt)
        seguidor.registrar(pan: Double(r.pan) / 1000, tilt: Double(r.tilt) / 1000, t: ahora)
        return enviada
    }

    /// Trama quieta en el acto (DETENER), sin esperar el ciclo.
    private func escribirQuieto() {
        _ = writeFrame(mando.tramaActual(pan: 0, tilt: 0), pan: 0, tilt: 0)
        ultimaEscritura = Self.ahora()
        ultimaSalidaMovia = false
    }

    private func writeFrame(_ frame: Data, pan: Int, tilt: Int) -> Bool {
        guard protocolReady else { lastMotionCommand = "Protocolo no listo"; return false }
        guard let target, let writeCharacteristic else { lastMotionCommand = "Sin conexión de escritura"; return false }
        guard target.canSendWriteWithoutResponse else {
            // Keep only the newest requested position so the control catches up
            // immediately when CoreBluetooth signals that the BLE queue is ready.
            pendingWriteFrame = frame
            lastMotionCommand = "Esperando canal BLE"
            return true
        }
        pendingWriteFrame = nil
        target.writeValue(frame, for: writeCharacteristic, type: .withoutResponse)
        if pan != 0 || tilt != 0 {
            let b = MandoGimbal.stick(pan: pan, tilt: tilt, escalaPan: mando.escalaPanActual, escalaTilt: mando.escalaTiltActual)
            lastMotionCommand = "TX PAN \(b.x) · TILT \(b.y)"
        }
        return true
    }

    // MARK: ciclo de 20 Hz: autónomo, seguro de 300 ms y estado
    private func iniciarTick() {
        tickTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                self?.cadaTick()
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }

    private func cadaTick() {
        let ahora = Self.ahora()
        let puede = protocolReady && ControlManual.autonomoPuedeMandar(
            modoAutonomo: modoAutonomo, detenido: mando.detenido, ahora: ahora, ultimaManual: horaManual)
        if puede != autonomoActivo {
            autonomoActivo = puede
            seguidor.reiniciar()
        }
        if autonomoActivo {
            let o = seguidor.paso(ahora)
            // Sin cuadro analizado en 300 ms no hay orden nueva: el seguro de MandoGimbal deja el gimbal quieto.
            if ControlManual.cuadroFresco(ahora: ahora, ultimoCuadro: vision.horaUltimoCuadro) {
                let m = ControlManual.ordenAutonoma(pan: o.pan, tilt: o.tilt, invertirPan: invertirAutoPan, invertirTilt: invertirAutoTilt)
                mando.ordenLocal(pan: m.pan, tilt: m.tilt, ahora: ahora)
            }
            escribirSalida(ahora: ahora)
        } else if protocolReady, ahora - ultimaEscritura >= 0.045, ultimaSalidaMovia || quietosPendientes > 0 {
            // Si las entradas dejaron de mandar sin soltar, aquí actúa el seguro: a los 300 ms sale quieto.
            escribirSalida(ahora: ahora)
        }
        actualizarOrigen(ahora: ahora)
    }

    private func actualizarOrigen(ahora: Double) {
        let texto: String
        if mando.detenido { texto = "DETENIDO · pulsa Reanudar (o Espacio)" }
        else if !protocolReady { texto = modoAutonomo ? "Autónomo · esperando el gimbal" : "Manual · esperando el gimbal" }
        else if automaticEnabled { texto = "Entrada externa (127.0.0.1:8766)" }
        else if autonomoActivo {
            if !ControlManual.cuadroFresco(ahora: ahora, ultimoCuadro: vision.horaUltimoCuadro) {
                texto = "Autónomo · sin imagen analizada (frenado)"
            } else {
                texto = "Autónomo · " + (seguidor.viendoPelota ? "siguiendo la pelota" : "sin pelota")
            }
        } else if modoAutonomo {
            let falta = max(0, ControlManual.manualGana - (ahora - horaManual))
            texto = "Manual · el autónomo vuelve en \(Int(falta.rounded(.up))) s"
        } else { texto = mando.frenado && ultimaSalidaMovia ? "Manual · frenado (seguro 300 ms)" : "Manual" }
        if origenControl != texto { origenControl = texto }
    }

    private func cambioModoAutonomo() {
        if modoAutonomo {
            if automaticEnabled { automaticEnabled = false }
            horaManual = -Double.infinity
            seguidor.reiniciar()
            vision.usarDetector(true)
        } else {
            vision.usarDetector(false)
            if autonomoActivo {
                autonomoActivo = false
                seguidor.reiniciar()
                let ahora = Self.ahora()
                mando.ordenLocal(pan: 0, tilt: 0, ahora: ahora)
                if protocolReady { escribirSalida(ahora: ahora) }
            }
        }
        actualizarOrigen(ahora: Self.ahora())
    }

    /// Pelotas y pies de jugadores del último cuadro analizado (VisionAutonoma, en main).
    private func observarDetecciones(pelotas: [(x: Double, y: Double, conf: Double)], pies: [(x: Double, y: Double)], t: Double) {
        guard modoAutonomo else { return }
        seguidor.observar(candidatos: pelotas, jugadores: pies, t: t)
    }

    // MARK: DETENER (prioridad sobre todo)
    func detener() {
        mando.detener()
        detenido = true
        cancelarEntradasManuales()
        smoothMotionTask?.cancel()
        smoothMotionTask = nil
        commandedPan = 0; commandedTilt = 0; desiredPan = 0; desiredTilt = 0
        if protocolReady { escribirQuieto() }
        motionStatus = "DETENIDO: el gimbal no se mueve hasta Reanudar"
        actualizarOrigen(ahora: Self.ahora())
    }

    func reanudar() {
        mando.reanudar()
        detenido = false
        seguidor.reiniciar()
        motionStatus = protocolReady ? "Reanudado" : motionStatus
        actualizarOrigen(ahora: Self.ahora())
    }

    func alternarDetener() { detenido ? reanudar() : detener() }

    func restablecerEscalaProbada() {
        escalaPan = MandoGimbal.escalaPan
        escalaTilt = MandoGimbal.escalaTilt
    }

    private func cancelarEntradasManuales() {
        joystickMotionTask?.cancel()
        joystickMotionTask = nil
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        hidMotionTask?.cancel()
        hidMotionTask = nil
        keyboardMotionTask?.cancel()
        keyboardMotionTask = nil
        keyboardKeys.removeAll()
        joystickPan = 0
        joystickTilt = 0
    }

    /// Keep the velocity command flowing even when the mouse remains still while held.
    /// The M0X stick frame is a rate command, so a single frame is not a sustained move.
    func updateJoystick(pan: Int, tilt: Int) {
        guard protocolReady else { return }
        keyboardMotionTask?.cancel()
        keyboardMotionTask = nil
        keyboardKeys.removeAll()
        gamepadMotionTask?.cancel()
        gamepadMotionTask = nil
        hidMotionTask?.cancel()
        hidMotionTask = nil
        joystickPan = pan
        joystickTilt = tilt
        joystickInputRevision &+= 1
        lastMotionCommand = "Entrada PAN \(pan) · TILT \(tilt) (milésimas)"
        // Send each mouse/gamepad update immediately; the repeat loop below only
        // keeps the last rate command alive when the control is held still.
        steer(pan: pan, tilt: tilt)
        guard joystickMotionTask == nil else { return }
        joystickMotionTask = Task { @MainActor in
            var lastRevision = self.joystickInputRevision
            while !Task.isCancelled, self.protocolReady {
                try? await Task.sleep(for: .milliseconds(20))
                guard !Task.isCancelled, self.protocolReady else { break }
                let revision = self.joystickInputRevision
                if revision == lastRevision {
                    self.steer(pan: self.joystickPan, tilt: self.joystickTilt)
                }
                lastRevision = revision
            }
            self.joystickMotionTask = nil
        }
    }

    private func handleArrowKey(_ keyCode: UInt16, pressed: Bool) {
        guard protocolReady else { return }
        if pressed { keyboardKeys.insert(keyCode) } else { keyboardKeys.remove(keyCode) }

        let f = ControlManual.flechas(derecha: keyboardKeys.contains(124), izquierda: keyboardKeys.contains(123),
                                      abajo: keyboardKeys.contains(125), arriba: keyboardKeys.contains(126))
        guard f.pan != 0 || f.tilt != 0 else {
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

        keyboardPan = f.pan
        keyboardTilt = f.tilt
        lastMotionCommand = "Teclas · PAN \(keyboardPan) · TILT \(keyboardTilt) (milésimas)"
        steer(pan: keyboardPan, tilt: keyboardTilt)

        guard keyboardMotionTask == nil else { return }
        keyboardMotionTask = Task { @MainActor in
            while !Task.isCancelled, self.protocolReady, !self.keyboardKeys.isEmpty {
                try? await Task.sleep(for: .milliseconds(20))
                guard !Task.isCancelled, self.protocolReady, !self.keyboardKeys.isEmpty else { break }
                self.steer(pan: self.keyboardPan, tilt: self.keyboardTilt)
            }
            self.keyboardMotionTask = nil
            if !Task.isCancelled { self.stopAndCenter() }
        }
    }

    /// Sends a short, documented low-speed PAN command without depending on mouse drag events.
    /// 10 bytes sobre el centro (138) con la escala vigente, dentro del límite de velocidad máxima.
    func testPan() {
        guard protocolReady else { motionStatus = "Conecta el gimbal antes de probar"; return }
        joystickMotionTask?.cancel()
        joystickPan = ControlManual.milesimasPrueba(bytes: 10, escala: mando.escalaPanActual)
        joystickTilt = 0
        let before = panReading
        motionStatus = "Prueba PAN en curso…"
        joystickMotionTask = Task { @MainActor in
            for _ in 0..<30 {
                self.steer(pan: self.joystickPan, tilt: self.joystickTilt)
                try? await Task.sleep(for: .milliseconds(42))
            }
            self.joystickMotionTask = nil
            self.stopAndCenter()
            try? await Task.sleep(for: .milliseconds(700))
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
        joystickPan = 0
        joystickTilt = ControlManual.milesimasPrueba(bytes: 10, escala: mando.escalaTiltActual)
        motionStatus = "Prueba TILT en curso…"
        joystickMotionTask = Task { @MainActor in
            for _ in 0..<30 {
                self.steer(pan: self.joystickPan, tilt: self.joystickTilt)
                try? await Task.sleep(for: .milliseconds(42))
            }
            self.joystickMotionTask = nil
            self.stopAndCenter()
            try? await Task.sleep(for: .milliseconds(700))
            self.motionStatus = "Prueba TILT finalizada · centrado"
        }
    }

    func stopAndCenter(pauseAutomatic: Bool = true) {
        if pauseAutomatic && automaticEnabled { automaticEnabled = false; return }
        cancelarEntradasManuales()
        guard protocolReady else { return }
        if !detenido { motionStatus = "Deteniendo y centrando…" }
        setMotionTarget(pan: 0, tilt: 0)
        stopTask?.cancel()
        stopTask = Task { @MainActor in
            while self.smoothMotionTask != nil, !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(30))
            }
            for _ in 0..<3 {
                guard !Task.isCancelled else { return }
                // Con el autónomo mandando, esto reenvía su orden (no lo pisa); si no, sale quieto.
                self.escribirSalida(ahora: Self.ahora())
                try? await Task.sleep(for: .milliseconds(45))
            }
            if !self.detenido { self.motionStatus = "Centrado" }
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
                try? await Task.sleep(for: .milliseconds(500))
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
                    guard self.protocolReady, hypot(rawX, rawY) > ControlManual.zonaMuerta else {
                        if self.gamepadMotionTask != nil || !self.autonomoActivo {
                            self.gamepadMotionTask?.cancel()
                            self.gamepadMotionTask = nil
                            self.stopAndCenter()
                        }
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
                            if hypot(rawX, rawY) <= ControlManual.zonaMuerta { break }
                            let pan = ControlManual.milesimas(ControlManual.curvaMando(rawX))
                            let tilt = ControlManual.milesimas(ControlManual.curvaMando(rawY))
                            self.steerPhysicalController(pan: pan, tilt: tilt)
                            try? await Task.sleep(for: .milliseconds(20))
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
        guard hypot(activeX, activeY) > ControlManual.zonaMuerta else {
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
                guard hypot(rawX, rawY) > ControlManual.zonaMuerta else { break }
                let pan = ControlManual.milesimas(ControlManual.curvaMando(rawX))
                let tilt = ControlManual.milesimas(ControlManual.curvaMando(rawY))
                self.steerPhysicalController(pan: pan, tilt: tilt)
                try? await Task.sleep(for: .milliseconds(20))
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
            // Como el iPhone: la primera trama después del inicio es quieta.
            mando.quieto()
            escribirQuieto()
        }
    }

    static func iso(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter(); formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return formatter.string(from: date)
    }
    private static func fileDate() -> String {
        let f = DateFormatter(); f.dateFormat = "yyyyMMdd-HHmmss"; return f.string(from: Date())
    }

    /// Bluetooth cortado o gimbal desconectado: quieto hasta la próxima orden (el DETENER enganchado se mantiene).
    fileprivate func perdioGimbal() {
        mando.quieto()
        cancelarEntradasManuales()
        smoothMotionTask?.cancel()
        smoothMotionTask = nil
        commandedPan = 0; commandedTilt = 0; desiredPan = 0; desiredTilt = 0
        pendingWriteFrame = nil
        if autonomoActivo { autonomoActivo = false; seguidor.reiniciar() }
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
            case .poweredOff: self.bluetoothState = "Bluetooth apagado"; self.perdioGimbal()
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
            self.perdioGimbal()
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
