// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/GimbalSuave.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import Foundation

/// Modo AUTÓNOMO del gimbal: sigue la pelota con la ley del modo **Suave** de
/// apps/gimbal-director/live/prediccion.mjs (`controlSuave`, mismos parámetros por defecto), sin PC.
/// Lógica pura (solo Foundation) para probarla con swiftc. Coordenadas: fracción de la imagen [0,1], x a la derecha,
/// y hacia abajo; pan > 0 gira a la derecha, tilt > 0 hacia abajo. Salida: velocidad pan/tilt en -1..1.
///
/// Más simple que el SeguidorPredictivo del PC (sin Kalman ni cámara fija): coordenadas "mundo" = imagen + giro
/// contado con las órdenes mandadas (con su retraso), pelota con filtro alfa-beta, predicción por velocidad hasta
/// que la orden llegue al motor, filtro de objetos estáticos (pelota falsa) y vuelta a quieto si se pierde > 1 s.
struct ParametrosSuave {
    // gimbal (los de prediccionDefaults; CALIBRAR con el gimbal real)
    var latencia = 0.15, latenciaCamara = 0.05, campoPan = 0.8, campoTilt = 0.8
    // pelota
    var confMin = 0.5, confInmediata = 0.8, velMax = 3.0, perdida = 1.0, salto = 0.2
    var alfa = 0.6, beta = 0.3
    // control
    var tiltTarget = 0.5, feedforward = 1.0, maxSpeed = 1.0
    var zonaAncho = 0.5, zonaAlto = 0.45, retorno = 0.5, respuestaSuave = 1.5, feedforwardSuave = 0.5
    var feedforwardZona = 0.3, velZona = 0.1, maxAccelSuave = 1.2
    var bordeUrgente = 0.4, respuestaUrgente = 3.0, maxAccelUrgente = 3.0, tiltSuave = 0.6
    // filtro de estáticos (filtro_pelota.mjs estaticosDefaults)
    var radioEstatico = 0.03, trasEstatico = 2.0, distJuego = 0.25, olvidoEstatico = 1.5
}

struct ResultadoSuave {
    var ex = 0.0, ey = 0.0, kx = 0.0, ky = 0.0, fx = 0.0, fy = 0.0, acel = 0.0, urgencia = 0.0
}

/// Ley de control del modo suave, por eje (port exacto de controlSuave). ex, ey: objetivo respecto del centro de la
/// zona (fracción de la imagen). corrige: histéresis (se modifica). vx, vy: velocidad de la pelota (mundo/s).
func controlSuave(_ corrige: inout (x: Bool, y: Bool), _ ex: Double, _ ey: Double, _ c: ParametrosSuave,
                  _ vx: Double = 0, _ vy: Double = 0) -> ResultadoSuave {
    var r = ResultadoSuave(acel: c.maxAccelSuave)
    var urg = 0.0
    func sinRuido(_ v: Double) -> Double { abs(v) <= c.velZona ? 0 : v - (v < 0 ? -1 : 1) * c.velZona }
    func signo(_ v: Double) -> Double { v > 0 ? 1 : (v < 0 ? -1 : 0) }
    for eje in 0..<2 {
        let e = eje == 0 ? ex : ey, mitad = (eje == 0 ? c.zonaAncho : c.zonaAlto) / 2
        let suav = eje == 0 ? 1 : c.tiltSuave, v = eje == 0 ? vx : vy
        let m = abs(e)
        var corr = eje == 0 ? corrige.x : corrige.y
        if m > mitad { corr = true } else if m <= mitad * c.retorno { corr = false }
        if eje == 0 { corrige.x = corr } else { corrige.y = corr }
        let u = max(0, min(1, (m - mitad) / max(1e-6, c.bordeUrgente - mitad)))
        urg = max(urg, u)
        let k = (c.respuestaSuave + (c.respuestaUrgente - c.respuestaSuave) * u) * suav
        let ff = (c.feedforwardSuave + (c.feedforward - c.feedforwardSuave) * u) * suav
        let err = corr ? signo(e) * max(0, m - mitad * c.retorno) : 0
        let f = corr ? ff * v : c.feedforwardZona * suav * sinRuido(v)
        if eje == 0 { r.ex = err; r.kx = k; r.fx = f } else { r.ey = err; r.ky = k; r.fy = f }
    }
    r.acel = c.maxAccelSuave + (c.maxAccelUrgente - c.maxAccelSuave) * urg
    r.urgencia = urg
    return r
}

/// Objetos quietos lejos del juego (cartel, bolso, auto rojo): se ignoran mientras sigan ahí (FiltroEstaticos).
struct FiltroEstaticos {
    struct Grupo { var x, y, ini, ult: Double; var estatico = false }
    private(set) var grupos: [Grupo] = []
    var radio = 0.03, tras = 2.0, distJuego = 0.25, olvido = 1.5

    /// lista en mundo; juego: centro de los jugadores en mundo (nil = no se sabe y no se descarta nada).
    mutating func filtrar(_ lista: [(x: Double, y: Double, conf: Double)], t: Double,
                          juego: (x: Double, y: Double)?) -> [(x: Double, y: Double, conf: Double)] {
        grupos.removeAll { t - $0.ult > olvido }
        var quedan: [(x: Double, y: Double, conf: Double)] = []
        for z in lista {
            var i = grupos.firstIndex { hypot(z.x - $0.x, (z.y - $0.y) * 9 / 16) <= radio }
            if let k = i {
                grupos[k].ult = t; grupos[k].x += (z.x - grupos[k].x) * 0.2; grupos[k].y += (z.y - grupos[k].y) * 0.2
            } else { grupos.append(Grupo(x: z.x, y: z.y, ini: t, ult: t)); i = grupos.count - 1 }
            let lejos = juego.map { hypot(z.x - $0.x, (z.y - $0.y) * 9 / 16) > distJuego } ?? false
            grupos[i!].estatico = t - grupos[i!].ini >= tras && lejos
            if !grupos[i!].estatico { quedan.append(z) }
        }
        if grupos.count > 40 { grupos.removeFirst(grupos.count - 40) }
        return quedan
    }
}

final class SeguidorSuave {
    var c: ParametrosSuave
    private var corrige = (x: false, y: false)
    private var ordenes: [(t: Double, pan: Double, tilt: Double)] = []   // lo que se mandó de verdad
    private var giro = (t: -Double.infinity, ox: 0.0, oy: 0.0)
    private var historia: [(t: Double, ox: Double, oy: Double)] = []
    private var pelota: (x: Double, y: Double, vx: Double, vy: Double, t: Double)?   // mundo
    private var tentativa: (x: Double, y: Double, t: Double)?
    private var estaticos = FiltroEstaticos()
    private var ultimoPaso: Double?
    private(set) var pan = 0.0, tilt = 0.0
    private(set) var descartadas = 0
    var viendoPelota: Bool { pelota != nil }

    init(_ c: ParametrosSuave = ParametrosSuave()) {
        self.c = c
        estaticos = Self.filtro(c)
    }
    private static func filtro(_ c: ParametrosSuave) -> FiltroEstaticos {
        var f = FiltroEstaticos()
        f.radio = c.radioEstatico; f.tras = c.trasEstatico; f.distJuego = c.distJuego; f.olvido = c.olvidoEstatico
        return f
    }
    func reiniciar() {
        corrige = (false, false); ordenes = []; giro = (-Double.infinity, 0, 0); historia = []
        pelota = nil; tentativa = nil; estaticos = Self.filtro(c)
        ultimoPaso = nil; pan = 0; tilt = 0
    }

    // MARK: giro del gimbal contado con las órdenes (con retraso, sin rampa)
    private func ordenEn(_ t: Double) -> (pan: Double, tilt: Double) {
        let limite = t - c.latencia
        for o in ordenes.reversed() where o.t <= limite { return (o.pan, o.tilt) }
        return (0, 0)
    }
    private func avanzar(_ s: (t: Double, ox: Double, oy: Double), hasta T: Double) -> (t: Double, ox: Double, oy: Double) {
        guard s.t.isFinite else { return (T, s.ox, s.oy) }
        var s = s
        while s.t < T - 1e-9 {
            let dt = min(0.01, T - s.t), o = ordenEn(s.t + dt / 2)
            s.ox += o.pan * c.campoPan * dt; s.oy += o.tilt * c.campoTilt * dt; s.t += dt
        }
        return s
    }
    private func giroEn(_ t: Double) -> (ox: Double, oy: Double) {
        guard let ultimo = historia.last else { return (giro.ox, giro.oy) }
        if t >= ultimo.t { let s = avanzar(giro, hasta: t); return (s.ox, s.oy) }
        if t <= historia[0].t { return (historia[0].ox, historia[0].oy) }
        var i = historia.count - 1
        while i > 0 && historia[i - 1].t > t { i -= 1 }
        let a = historia[i - 1], b = historia[i], u = (t - a.t) / max(1e-9, b.t - a.t)
        return (a.ox + (b.ox - a.ox) * u, a.oy + (b.oy - a.oy) * u)
    }

    // MARK: detecciones
    /// candidatos: todas las pelotas del detector (0..1 de la imagen, confianza); jugadores: pies (0..1).
    /// t: hora de la IMAGEN (uptime, s).
    func observar(candidatos: [(x: Double, y: Double, conf: Double)], jugadores: [(x: Double, y: Double)], t: Double) {
        let ti = t - c.latenciaCamara, o = giroEn(ti)
        var lista = candidatos.filter { $0.conf >= c.confMin && $0.x.isFinite && $0.y.isFinite }
            .map { (x: $0.x + o.ox, y: $0.y + o.oy, conf: $0.conf) }
        var juego: (x: Double, y: Double)?
        if jugadores.count >= 2 {
            let xs = jugadores.map { $0.x + o.ox }.sorted(), ys = jugadores.map { $0.y + o.oy }.sorted()
            juego = (xs[xs.count / 2], ys[ys.count / 2])
        }
        let n0 = lista.count
        lista = estaticos.filtrar(lista, t: ti, juego: juego)
        descartadas += n0 - lista.count
        if let p = pelota, ti - p.t > c.perdida { pelota = nil }
        if let p = pelota {
            let dt = max(0, ti - p.t), px = p.x + p.vx * dt, py = p.y + p.vy * dt
            let radio = c.salto + c.velMax * dt * 0.5
            let mejor = lista.filter { hypot($0.x - px, $0.y - py) <= radio }
                .min { hypot($0.x - px, $0.y - py) - $0.conf * 0.05 < hypot($1.x - px, $1.y - py) - $1.conf * 0.05 }
            if let z = mejor, dt > 0 {
                let rx = z.x - px, ry = z.y - py
                let vx = max(-c.velMax, min(c.velMax, p.vx + c.beta * rx / dt))
                let vy = max(-c.velMax, min(c.velMax, p.vy + c.beta * ry / dt))
                pelota = (px + c.alfa * rx, py + c.alfa * ry, vx, vy, ti)
                return
            }
            if mejor != nil { return }  // mismo instante: nada que agregar
        }
        // Sin pista (o la pista no vio nada): una muy segura, o dos coherentes seguidas.
        guard let z = lista.max(by: { $0.conf < $1.conf }) else { return }
        if let q = tentativa, ti > q.t, ti - q.t <= 0.45,
           hypot(z.x - q.x, z.y - q.y) <= 0.06 + c.velMax * (ti - q.t) {
            let dt = ti - q.t
            if pelota == nil || ti - pelota!.t >= 0.2 {
                pelota = (z.x, z.y, max(-c.velMax, min(c.velMax, (z.x - q.x) / dt)),
                          max(-c.velMax, min(c.velMax, (z.y - q.y) / dt)), ti)
            }
        } else if pelota == nil, z.conf >= c.confInmediata {
            pelota = (z.x, z.y, 0, 0, ti)
        }
        tentativa = (z.x, z.y, ti)
    }

    // MARK: control (llamar a ~20 Hz aunque no haya detección nueva)
    /// Devuelve pan/tilt en -1..1. registrar: la orden que salió de verdad (0,0 si el puente frenó).
    func paso(_ t: Double) -> (pan: Double, tilt: Double) {
        let dt = ultimoPaso.map { max(0, min(0.2, t - $0)) } ?? 0.05
        ultimoPaso = t
        giro = avanzar(giro, hasta: t)
        historia.append(giro)
        if historia.count > 300 { historia.removeFirst(100) }
        if let p = pelota, t - c.latenciaCamara - p.t > c.perdida { pelota = nil; corrige = (false, false) }
        var wp = 0.0, wt = 0.0, acel = c.maxAccelSuave
        if let p = pelota {
            // Donde estará la pelota cuando la orden de ahora llegue al motor, en la imagen que habrá entonces.
            let T = t + c.latencia, tau = max(0, min(T - p.t, 0.3 + c.latencia))
            let og = giroEn(T)
            let ax = p.x + p.vx * tau - og.ox, ay = p.y + p.vy * tau - og.oy
            let s = controlSuave(&corrige, ax - 0.5, ay - 0.5 - (c.tiltTarget - 0.5), c, p.vx, p.vy)
            wp = (s.fx + s.kx * s.ex) / c.campoPan
            wt = (s.fy + s.ky * s.ey) / c.campoTilt
            wp = max(-c.maxSpeed, min(c.maxSpeed, wp)); wt = max(-c.maxSpeed, min(c.maxSpeed, wt))
            acel = s.acel
        }
        func rampa(_ v: Double, _ w: Double) -> Double { v + max(-acel * dt, min(acel * dt, w - v)) }
        pan = rampa(pan, wp); tilt = rampa(tilt, wt)
        if abs(pan) < 0.01 && wp == 0 { pan = 0 }
        if abs(tilt) < 0.01 && wt == 0 { tilt = 0 }
        return (pan, tilt)
    }
    /// La orden que realmente salió al gimbal (después del límite, el seguro y DETENER).
    func registrar(pan: Double, tilt: Double, t: Double) {
        ordenes.append((t, pan, tilt))
        if ordenes.count > 400 { ordenes.removeFirst(100) }
    }
}
