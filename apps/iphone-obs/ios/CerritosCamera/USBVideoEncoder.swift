import AVFoundation
import VideoToolbox
import CoreImage

/// H.264/HEVC por VideoToolbox para el tunel USB (CCAM v2). Una sola captura en codificacion; descartar ANTES de
/// codificar conserva las referencias P. Se usa solo desde la cola de la camara.
final class USBVideoEncoder {
    private var session: VTCompressionSession?
    private let context = CIContext()
    private var config = ""
    private var forceKey = true
    func close() {
        if let session { VTCompressionSessionInvalidate(session) }
        session = nil; config = ""; forceKey = true
    }
    /// Tras un paquete perdido (descartado por VideoToolbox o mal armado) el siguiente sale clave.
    func requestKeyFrame() { forceKey = true }
    deinit { close() }
    private func check(_ status: OSStatus) throws {
        if status != noErr { throw NSError(domain: "Video USB", code: Int(status)) }
    }
    private func makeSession(codec: UInt8, width w: Int, height h: Int, bitrate: Int, fps: Int) throws -> VTCompressionSession {
        // En iOS el H.264/HEVC siempre es por hardware; la clave publica para exigirlo existe desde iOS 17.4.
        var specification: CFDictionary?
        if #available(iOS 17.4, *) {
            let required: [CFString: Any] = [kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true]
            specification = required as CFDictionary
        }
        let attributes: [CFString: Any] = [
            kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey: w,
            kCVPixelBufferHeightKey: h,
            kCVPixelBufferIOSurfacePropertiesKey: [String: Any](),
        ]
        var created: VTCompressionSession?
        try check(VTCompressionSessionCreate(allocator: kCFAllocatorDefault, width: Int32(w), height: Int32(h),
            codecType: codec == 2 ? kCMVideoCodecType_HEVC : kCMVideoCodecType_H264,
            encoderSpecification: specification, imageBufferAttributes: attributes as CFDictionary,
            compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &created))
        guard let created else { throw NSError(domain: "Video USB", code: -1) }
        // Imprescindibles: sin B-frames (un cuadro por paquete, sin reordenar) y el bitrate pedido.
        let required: [(CFString, CFTypeRef)] = [
            (kVTCompressionPropertyKey_AllowFrameReordering, NSNumber(value: false)),
            (kVTCompressionPropertyKey_AverageBitRate, NSNumber(value: bitrate)),
        ]
        for (key, value) in required {
            let status = VTSessionSetProperty(created, key: key, value: value)
            if status != noErr { VTCompressionSessionInvalidate(created); try check(status) }
        }
        // Deseables: si este hardware no acepta alguna, se sigue (no se pierde el video por una propiedad).
        let optional: [(CFString, CFTypeRef)] = [
            (kVTCompressionPropertyKey_RealTime, NSNumber(value: true)),
            (kVTCompressionPropertyKey_MaxFrameDelayCount, NSNumber(value: 0)),
            (kVTCompressionPropertyKey_MaxKeyFrameInterval, NSNumber(value: max(1, fps / 2))),
            (kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, NSNumber(value: 0.5)),
            (kVTCompressionPropertyKey_ExpectedFrameRate, NSNumber(value: fps)),
            (kVTCompressionPropertyKey_ProfileLevel,
             codec == 2 ? kVTProfileLevel_HEVC_Main_AutoLevel : kVTProfileLevel_H264_High_AutoLevel),
        ]
        for (key, value) in optional { _ = VTSessionSetProperty(created, key: key, value: value) }
        let prepared = VTCompressionSessionPrepareToEncodeFrames(created)
        if prepared != noErr { VTCompressionSessionInvalidate(created); try check(prepared) }
        return created
    }
    /// completion(payload Annex B o nil si no hubo paquete, es clave, ancho, alto), en un hilo de VideoToolbox.
    func encode(_ pixel: CVPixelBuffer, codec: UInt8, bitrate: Int, fps: Int, time: Double,
                completion: @escaping (Data?, Bool, Int, Int) -> Void) throws {
        let sourceW = CVPixelBufferGetWidth(pixel), sourceH = CVPixelBufferGetHeight(pixel)
        let scale = min(1, 1920.0 / Double(max(sourceW, sourceH)))
        let w = Int(Double(sourceW) * scale) / 2 * 2, h = Int(Double(sourceH) * scale) / 2 * 2
        let key = "\(codec)/\(w)/\(h)/\(bitrate)/\(fps)"
        if config != key {
            // Cambio de codec, orientacion, fps o bitrate: encoder nuevo y primer cuadro clave con parametros.
            close()
            session = try makeSession(codec: codec, width: w, height: h, bitrate: bitrate, fps: fps)
            config = key
        }
        guard let session else { return }
        var input = pixel
        if sourceW != w || sourceH != h {
            // Grabacion local en 4K: USB/OBS sigue en 1080p.
            guard let pool = VTCompressionSessionGetPixelBufferPool(session) else { throw NSError(domain: "Video USB", code: -2) }
            var scaled: CVPixelBuffer?
            try check(CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &scaled))
            guard let scaled else { throw NSError(domain: "Video USB", code: -3) }
            context.render(CIImage(cvPixelBuffer: pixel).transformed(by: CGAffineTransform(scaleX: scale, y: scale)), to: scaled)
            input = scaled
        }
        var options: CFDictionary?
        if forceKey {
            let force: [CFString: Any] = [kVTEncodeFrameOptionKey_ForceKeyFrame: true]
            options = force as CFDictionary
        }
        forceKey = false
        try check(VTCompressionSessionEncodeFrame(session, imageBuffer: input,
            presentationTimeStamp: CMTime(seconds: time, preferredTimescale: 1_000_000_000),
            duration: CMTime(value: 1, timescale: CMTimeScale(fps)), frameProperties: options, infoFlagsOut: nil) { status, flags, sample in
                guard status == noErr, !flags.contains(.frameDropped), let sample else { completion(nil, false, w, h); return }
                let isKey = USBVideoEncoder.isKeyFrame(sample)
                completion(USBVideoEncoder.annexB(sample, codec: codec, key: isKey), isKey, w, h)
            })
    }
    static func isKeyFrame(_ sample: CMSampleBuffer) -> Bool {
        guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]],
              let first = attachments.first else { return true }
        return !((first[kCMSampleAttachmentKey_NotSync] as? Bool) ?? false)
    }
    /// AVCC/HVCC (largo + NAL) -> Annex B (00 00 00 01 + NAL). En claves antepone SPS/PPS (y VPS en HEVC).
    static func annexB(_ sample: CMSampleBuffer, codec: UInt8, key: Bool) -> Data? {
        guard let format = CMSampleBufferGetFormatDescription(sample), let block = CMSampleBufferGetDataBuffer(sample) else { return nil }
        var result = Data()
        var count = 0
        var lengthBytes: Int32 = 0
        func parameter(_ index: Int, _ pointer: inout UnsafePointer<UInt8>?, _ size: inout Int) -> OSStatus {
            if codec == 2 {
                return CMVideoFormatDescriptionGetHEVCParameterSetAtIndex(format, parameterSetIndex: index,
                    parameterSetPointerOut: &pointer, parameterSetSizeOut: &size,
                    parameterSetCountOut: &count, nalUnitHeaderLengthOut: &lengthBytes)
            }
            return CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: index,
                parameterSetPointerOut: &pointer, parameterSetSizeOut: &size,
                parameterSetCountOut: &count, nalUnitHeaderLengthOut: &lengthBytes)
        }
        var pointer: UnsafePointer<UInt8>?
        var size = 0
        guard parameter(0, &pointer, &size) == noErr, (1...4).contains(lengthBytes) else { return nil }
        if key {
            let total = count
            for i in 0..<total {
                guard parameter(i, &pointer, &size) == noErr, let bytes = pointer else { return nil }
                result.append(contentsOf: [0, 0, 0, 1])
                result.append(bytes, count: size)
            }
        }
        let length = CMBlockBufferGetDataLength(block)
        guard length > 0 else { return nil }
        var bytes = Data(count: length)
        let status = bytes.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) -> OSStatus in
            CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: buffer.baseAddress!)
        }
        guard status == noErr else { return nil }
        let prefix = Int(lengthBytes)
        var offset = 0
        while offset < length {
            guard offset + prefix <= length else { return nil }
            var n = 0
            for _ in 0..<prefix { n = (n << 8) | Int(bytes[offset]); offset += 1 }
            guard n > 0, offset + n <= length else { return nil }
            result.append(contentsOf: [0, 0, 0, 1])
            result.append(bytes[offset..<(offset + n)])
            offset += n
        }
        return result
    }
}
