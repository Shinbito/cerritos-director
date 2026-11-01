// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <windows.h>
#include <wincodec.h>
#include <wrl/client.h>
#include <cstdint>
#include <vector>

struct BgraImage {
    uint32_t width = 0;
    uint32_t height = 0;
    std::vector<uint8_t> pixels;
};
class WicDecoder {
public:
    WicDecoder();
    BgraImage decode(const std::vector<uint8_t> &jpeg);
private:
    Microsoft::WRL::ComPtr<IWICImagingFactory> factory_;
};
