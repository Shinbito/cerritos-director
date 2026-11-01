// SPDX-License-Identifier: GPL-2.0-or-later
#include "wic_decoder.hpp"
#include "ccam.hpp"
#include <stdexcept>

using Microsoft::WRL::ComPtr;
namespace {
void checked(HRESULT hr, const char *message)
{
    if (FAILED(hr)) throw std::runtime_error(message);
}
}
WicDecoder::WicDecoder()
{
    checked(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
        __uuidof(IWICImagingFactory), reinterpret_cast<void **>(factory_.GetAddressOf())),
        "No se pudo iniciar el decodificador JPEG de Windows (WIC)");
}
BgraImage WicDecoder::decode(const std::vector<uint8_t> &jpeg)
{
    if (jpeg.size() < 4 || jpeg.size() > ccam::max_jpeg_size || jpeg[0] != 0xff || jpeg[1] != 0xd8)
        throw std::runtime_error("El cuadro no es un JPEG compatible");
    ComPtr<IWICStream> stream;
    checked(factory_->CreateStream(stream.GetAddressOf()), "No se pudo crear stream WIC");
    // WIC conserva acceso a esta memoria hasta terminar CopyPixels, dentro de esta llamada.
    checked(stream->InitializeFromMemory(const_cast<BYTE *>(jpeg.data()), DWORD(jpeg.size())), "Memoria JPEG no valida");
    ComPtr<IWICBitmapDecoder> decoder;
    checked(factory_->CreateDecoderFromStream(stream.Get(), nullptr, WICDecodeMetadataCacheOnLoad,
        decoder.GetAddressOf()), "WIC no pudo abrir el JPEG");
    GUID container{};
    checked(decoder->GetContainerFormat(&container), "No se pudo consultar formato WIC");
    if (!IsEqualGUID(container, GUID_ContainerFormatJpeg)) throw std::runtime_error("Solo se admite JPEG");
    UINT frame_count = 0;
    checked(decoder->GetFrameCount(&frame_count), "No se pudo consultar cuadro WIC");
    if (frame_count != 1) throw std::runtime_error("JPEG con cantidad de cuadros no valida");
    ComPtr<IWICBitmapFrameDecode> frame;
    checked(decoder->GetFrame(0, frame.GetAddressOf()), "No se pudo leer el cuadro JPEG");
    UINT width = 0, height = 0;
    checked(frame->GetSize(&width, &height), "No se pudo leer el tamano JPEG");
    // Limite independiente del tamano comprimido: evita asignaciones descontroladas.
    if (!width || !height || width > 1920 || height > 1920 || uint64_t(width) * height > 1920u * 1080u)
        throw std::runtime_error("Resolucion JPEG fuera del limite (hasta 1080p, incluida orientacion vertical)");
    ComPtr<IWICFormatConverter> converter;
    checked(factory_->CreateFormatConverter(converter.GetAddressOf()), "No se pudo crear conversor BGRA");
    checked(converter->Initialize(frame.Get(), GUID_WICPixelFormat32bppBGRA,
        WICBitmapDitherTypeNone, nullptr, 0.0, WICBitmapPaletteTypeCustom), "No se pudo convertir JPEG a BGRA");
    BgraImage result;
    result.width = width; result.height = height;
    result.pixels.resize(std::size_t(width) * height * 4);
    checked(converter->CopyPixels(nullptr, width * 4, UINT(result.pixels.size()), result.pixels.data()),
        "No se pudo decodificar el JPEG completo");
    // La app envia la orientacion aplicada a los pixeles; no se interpreta EXIF aqui.
    return result;
}
