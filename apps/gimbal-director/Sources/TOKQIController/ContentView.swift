import SwiftUI
import CoreBluetooth

struct ContentView: View {
    @EnvironmentObject private var ble: BLEController
    @State private var joystick = CGSize.zero
    @State private var showAdvanced = false

    private let background = Color(red: 0.055, green: 0.065, blue: 0.08)
    private let panel = Color(red: 0.10, green: 0.115, blue: 0.14)

    var body: some View {
        VStack(spacing: 0) {
            header
            HStack {
                Toggle("Seguimiento automático", isOn: $ble.automaticEnabled)
                    .disabled(!ble.protocolReady)
                Text(ble.automationStatus).font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Detener automático") { ble.automaticEnabled = false }
            }.padding(.horizontal, 24).padding(.vertical, 8)
            HStack(alignment: .top, spacing: 18) {
                VStack(spacing: 16) {
                    connectionPanel
                    devicePanel
                }.frame(width: 340)
                controlPanel.frame(maxWidth: .infinity)
            }
            .padding(20)
            advancedPanel
            Spacer(minLength: 0)
            footer
        }
        .frame(minWidth: 940, minHeight: 560)
        .background(background.ignoresSafeArea())
        .onChange(of: ble.connectionState) { state in if state == "Desconectado" { joystick = .zero } }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Image(systemName: "dot.radiowaves.left.and.right").font(.system(size: 24, weight: .semibold)).foregroundStyle(.cyan)
            VStack(alignment: .leading, spacing: 2) {
                Text("TOKQI Controller").font(.system(size: 21, weight: .bold))
                Text("Control sencillo del estabilizador").font(.system(size: 12)).foregroundStyle(.white.opacity(0.55))
            }
            Spacer()
        }
        .padding(.horizontal, 24).padding(.vertical, 18)
        .background(panel)
    }

    private var connectionPanel: some View {
        VStack(alignment: .leading, spacing: 14) {
            sectionTitle("GIMBAL", icon: "camera.macro")
            HStack {
                Circle().fill(ble.connectedName == nil ? Color.orange : Color.green).frame(width: 8, height: 8)
                Text(connectionLabel)
                    .font(.system(size: 13, weight: .medium))
                Spacer()
            }
            HStack(spacing: 8) {
                if ble.connectedName == nil {
                    Button { ble.isScanning ? ble.stopScan() : ble.scan() } label: {
                        Label(ble.isScanning ? "Detener búsqueda" : "Buscar gimbal", systemImage: ble.isScanning ? "stop.fill" : "dot.radiowaves.left.and.right")
                            .frame(maxWidth: .infinity)
                    }.buttonStyle(.borderedProminent).tint(.cyan)
                } else {
                    Button { ble.reconnect() } label: { Label("Reconectar", systemImage: "arrow.clockwise") }
                        .buttonStyle(.borderedProminent).tint(.cyan)
                    Button("Desconectar") { ble.disconnect() }.buttonStyle(.bordered)
                }
            }
            Text(connectionHint)
                .font(.system(size: 11)).foregroundStyle(.white.opacity(0.52))
        }.padding(16).background(panel, in: RoundedRectangle(cornerRadius: 14))
    }

    private var devicePanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            sectionTitle("GIMBALS ENCONTRADOS", icon: "camera.macro")
            if tokqiPeripherals.isEmpty {
                Text("Enciéndelo y pulsa «Buscar gimbal».").font(.system(size: 12)).foregroundStyle(.white.opacity(0.5)).padding(.vertical, 10)
            } else {
                ScrollView { VStack(spacing: 7) {
                    ForEach(tokqiPeripherals, id: \.identifier) { peripheral in
                        let name = ble.displayName(peripheral)
                        Button { ble.connect(peripheral) } label: {
                            HStack {
                                Image(systemName: "checkmark.seal.fill").foregroundStyle(.cyan)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(name).font(.system(size: 12, weight: .semibold))
                                    Text("Estabilizador detectado")
                                        .font(.system(size: 10)).foregroundStyle(.white.opacity(0.5))
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.system(size: 10)).foregroundStyle(.white.opacity(0.4))
                            }.padding(10).background(Color.white.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
                        }.buttonStyle(.plain)
                    }
                }}.frame(maxHeight: 150)
            }
        }.padding(16).background(panel, in: RoundedRectangle(cornerRadius: 14))
    }

    private var protocolPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            sectionTitle("GATT / PROTOCOLO", icon: "point.3.connected.trianglepath.dotted")
            if ble.services.isEmpty {
                Text("Los servicios y características aparecerán al conectar.").font(.system(size: 11)).foregroundStyle(.white.opacity(0.5))
            } else {
                ScrollView { VStack(alignment: .leading, spacing: 9) {
                    ForEach(ble.characteristics.indices, id: \.self) { i in
                        let c = ble.characteristics[i]
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(c.service) / \(c.uuid)").font(.system(size: 11, weight: .semibold, design: .monospaced))
                            Text(c.properties.isEmpty ? "Propiedades no disponibles" : c.properties)
                                .font(.system(size: 10)).foregroundStyle(c.uuid == "FFE2" ? .cyan : .white.opacity(0.55))
                        }
                    }
                }}.frame(maxHeight: 155)
            }
            Text("Protocolo M0X · PAN/TILT probado en M0X-020D03").font(.system(size: 10, weight: .medium)).foregroundStyle(.green)
        }.padding(16).background(panel, in: RoundedRectangle(cornerRadius: 14))
    }

    private var controlPanel: some View {
        HStack(spacing: 24) {
            VStack(alignment: .leading, spacing: 12) {
                sectionTitle("CONTROL", icon: "gamecontroller")
                Text(ble.protocolReady ? "Listo para mover" : "Conecta el gimbal para empezar")
                    .font(.system(size: 11)).foregroundStyle(ble.protocolReady ? .green : .orange)
                ZStack {
                    Circle().fill(Color.black.opacity(0.28)).overlay(Circle().stroke(Color.white.opacity(0.12), lineWidth: 1))
                    Path { p in p.move(to: CGPoint(x: 90, y: 8)); p.addLine(to: CGPoint(x: 90, y: 172)); p.move(to: CGPoint(x: 8, y: 90)); p.addLine(to: CGPoint(x: 172, y: 90)) }.stroke(Color.white.opacity(0.10), lineWidth: 1)
                    Circle().fill(Color.cyan.opacity(0.18)).frame(width: 70, height: 70)
                    Circle().fill(Color.cyan.gradient).frame(width: 34, height: 34).shadow(color: .cyan.opacity(0.4), radius: 8)
                        .offset(joystick)
                }.frame(width: 180, height: 180)
                    .gesture(DragGesture(minimumDistance: 0).onChanged { value in
                        let dx = value.location.x - 90, dy = value.location.y - 90
                        let distance = max(1, hypot(dx, dy)), scale = min(60 / distance, 1)
                        joystick = CGSize(width: dx * scale, height: dy * scale)
                        // DragGesture coordinates use points (0...60); the BLE
                        // stick expects normalized velocity around 128.
                        let gain = 127.0 * ble.joystickSpeed / 60.0
                        let x = Int((Double(GimbalProtocol.center) + joystick.width * gain).rounded())
                        let y = Int((Double(GimbalProtocol.center) - joystick.height * gain).rounded())
                        ble.updateJoystick(x: x, y: y)
                    }.onEnded { _ in
                        withAnimation(.spring(response: 0.25)) { joystick = .zero }
                        ble.stopAndCenter()
                    })
                HStack {
                    Text("Velocidad máxima").font(.system(size: 10)).foregroundStyle(.white.opacity(0.6))
                    Slider(value: $ble.joystickSpeed, in: 0.08...1.0).frame(width: 100).disabled(!ble.protocolReady)
                    Text("\(Int(ble.joystickSpeed * 100))%").font(.system(size: 10, design: .monospaced)).frame(width: 32)
                }
                Button { withAnimation { joystick = .zero }; ble.stopAndCenter() } label: {
                    Label("Detener y centrar", systemImage: "scope").frame(maxWidth: .infinity)
                }.buttonStyle(.bordered).disabled(!ble.protocolReady)
                Text("Flechas: ←/→ PAN · ↑/↓ TILT · mantén para mover")
                    .font(.system(size: 9)).foregroundStyle(.white.opacity(0.5))
            }
            Rectangle().fill(Color.white.opacity(0.08)).frame(width: 1, height: 230)
            VStack(alignment: .leading, spacing: 11) {
                sectionTitle("MANDO FÍSICO", icon: "gamecontroller.fill")
                Text(gamepadLabel)
                    .font(.system(size: 12)).foregroundStyle(.white.opacity(0.7))
                Toggle("Usar palancas por separado", isOn: $ble.splitAnalogSticks)
                    .toggleStyle(.switch).font(.system(size: 12, weight: .medium))
                Text("Activado: izquierda mueve PAN y el eje vertical de la derecha mueve TILT.")
                    .font(.system(size: 11)).foregroundStyle(.white.opacity(0.52)).fixedSize(horizontal: false, vertical: true)
                Toggle("Movimiento suave", isOn: $ble.smoothMotion)
                    .toggleStyle(.switch).font(.system(size: 12, weight: .medium))
                Text("Acelera y frena gradualmente para un movimiento menos brusco.")
                    .font(.system(size: 11)).foregroundStyle(.white.opacity(0.52)).fixedSize(horizontal: false, vertical: true)
                Text("El movimiento aumenta poco a poco: cuanto más inclines la palanca, más rápido se moverá.")
                    .font(.system(size: 11)).foregroundStyle(.white.opacity(0.52)).fixedSize(horizontal: false, vertical: true)
                Spacer()
                Label(ble.protocolReady ? "Conectado" : "Sin conexión", systemImage: ble.protocolReady ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 11, weight: .medium)).foregroundStyle(ble.protocolReady ? .green : .orange)
            }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6)
        }.padding(18).background(panel, in: RoundedRectangle(cornerRadius: 14)).frame(height: 310)
    }

    private var packetPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                sectionTitle("PAQUETES RECIBIDOS · FFE2", icon: "waveform.path")
                Spacer()
                Text("\(ble.packetCount) paquetes").font(.system(size: 10, design: .monospaced)).foregroundStyle(.white.opacity(0.55))
                Menu("Exportar") {
                    Button("Exportar CSV…") { ble.export("CSV") }
                    Button("Exportar TXT…") { ble.export("TXT") }
                }.menuStyle(.borderlessButton).fixedSize()
                Button("Limpiar") { ble.clearLog() }.buttonStyle(.borderless).font(.system(size: 11))
            }
            if ble.records.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "waveform").font(.system(size: 25)).foregroundStyle(.white.opacity(0.35))
                    Text("Esperando datos BLE").font(.system(size: 13, weight: .medium))
                    Text("Al conectar, las notificaciones y lecturas se mostrarán aquí.").font(.system(size: 11)).foregroundStyle(.white.opacity(0.48))
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 5) {
                            ForEach(ble.records) { record in
                                HStack(alignment: .firstTextBaseline, spacing: 10) {
                                    Text(time(record.date)).foregroundStyle(.white.opacity(0.45)).frame(width: 100, alignment: .leading)
                                    Text("\(record.length)B").foregroundStyle(.cyan).frame(width: 34, alignment: .trailing)
                                    Text(record.hex).foregroundStyle(.green.opacity(0.9)).textSelection(.enabled)
                                }.font(.system(size: 10, design: .monospaced)).id(record.id)
                            }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }.onChange(of: ble.packetCount) { _ in if let last = ble.records.last { proxy.scrollTo(last.id, anchor: .bottom) } }
                }
            }
        }.padding(16).background(panel, in: RoundedRectangle(cornerRadius: 14)).frame(maxHeight: .infinity)
    }

    private var advancedPanel: some View {
        DisclosureGroup(isExpanded: $showAdvanced) {
            HStack(alignment: .top, spacing: 16) {
                VStack(spacing: 12) {
                    controllerSettingsPanel
                    protocolPanel
                }.frame(width: 340)
                packetPanel.frame(maxHeight: 250)
            }.padding(.top, 12).padding(.horizontal, 20).padding(.bottom, 12)
        } label: {
            Label("Más opciones y diagnóstico", systemImage: "slider.horizontal.3")
                .font(.system(size: 11, weight: .medium)).foregroundStyle(.white.opacity(0.65))
        }
        .padding(.horizontal, 24).padding(.bottom, 10)
    }

    private var controllerSettingsPanel: some View {
        VStack(alignment: .leading, spacing: 8) {
            sectionTitle("AJUSTES DEL MANDO", icon: "gamecontroller")
            Toggle("Intercambiar PAN / TILT", isOn: $ble.swapPhysicalAxes).toggleStyle(.checkbox)
            Toggle("Invertir dirección PAN", isOn: $ble.invertPhysicalPan).toggleStyle(.checkbox)
            Toggle("Invertir dirección TILT", isOn: $ble.invertPhysicalTilt).toggleStyle(.checkbox)
            HStack {
                Button("Probar PAN") { ble.testPan() }.disabled(!ble.protocolReady)
                Button("Probar TILT") { ble.testTilt() }.disabled(!ble.protocolReady)
            }.buttonStyle(.bordered)
        }.font(.system(size: 10)).padding(14).background(panel, in: RoundedRectangle(cornerRadius: 14))
    }

    private var footer: some View {
        HStack {
            Image(systemName: "info.circle")
            Text("Suelta la palanca o las flechas para detener el movimiento.")
            Spacer()
            Text("TOKQI Controller").foregroundStyle(.white.opacity(0.4))
        }.font(.system(size: 10)).foregroundStyle(.white.opacity(0.58)).padding(.horizontal, 24).padding(.vertical, 12)
    }

    private var tokqiPeripherals: [CBPeripheral] {
        ble.peripherals.filter { isTOKQI(ble.displayName($0)) }
    }

    private var connectionLabel: String {
        if let connectedName = ble.connectedName { return "Conectado a \(connectedName)" }
        if ble.connectionState == "Conectando…" { return "Conectando…" }
        return "Desconectado"
    }

    private var gamepadLabel: String {
        guard !ble.gamepadNames.isEmpty else { return "No hay mando conectado" }
        return ble.gamepadNames.contains("USB Gamepad (HID)") ? "Mando USB conectado" : "Mando conectado"
    }

    private var connectionHint: String {
        if ble.isScanning { return "Buscando tu gimbal cercano…" }
        if ble.connectedName != nil { return "Ya puedes controlar el movimiento." }
        if ble.bluetoothState == "Bluetooth apagado" { return "Activa Bluetooth en Ajustes del Sistema." }
        if ble.bluetoothState == "Permiso Bluetooth denegado" { return "Permite Bluetooth para TOKQI Controller." }
        return "Enciende el gimbal y pulsa «Buscar gimbal»."
    }

    private func sectionTitle(_ title: String, icon: String) -> some View {
        Label(title, systemImage: icon).font(.system(size: 10, weight: .bold)).tracking(0.7).foregroundStyle(.white.opacity(0.72))
    }
    private func isTOKQI(_ name: String?) -> Bool {
        guard let name = name?.uppercased() else { return false }
        return name.contains("MOX") || name.contains("M0X") || name.contains("M02") || name.contains("TOKQI")
    }
    private func time(_ date: Date) -> String {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss.SSS"; return f.string(from: date)
    }
}
