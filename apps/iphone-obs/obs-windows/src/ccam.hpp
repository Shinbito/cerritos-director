// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <array>
#include <cstddef>
#include <cstdint>
#include <stdexcept>

namespace ccam {
constexpr std::size_t header_size = 24;
constexpr uint32_t max_jpeg_size = 8u * 1024u * 1024u;
constexpr uint16_t device_port = 2345;
struct Header {
    uint32_t jpeg_size;
    uint32_t sequence;
    uint64_t capture_uptime_ns; // Solo metadato del iPhone; NO es el reloj OBS.
};
inline uint32_t read_be32(const uint8_t *p)
{
    return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) |
           (uint32_t(p[2]) << 8) | uint32_t(p[3]);
}
inline Header parse_header(const uint8_t *p, std::size_t size)
{
    if (size != header_size) throw std::runtime_error("Cabecera CCAM incompleta");
    if (p[0] != 'C' || p[1] != 'C' || p[2] != 'A' || p[3] != 'M')
        throw std::runtime_error("Magic CCAM incorrecto");
    // Flags v1: grabacion, dual-wide y zoom cuantizado; no cambian el largo del paquete.
    if (p[4] != 1 || (!(p[5] & 2) && (p[5] >> 2)) || p[6] != 0 || p[7] != header_size)
        throw std::runtime_error("Version, flags o tamano CCAM no compatibles");
    Header out{read_be32(p + 8), read_be32(p + 12), 0};
    for (unsigned i = 16; i < 24; ++i) out.capture_uptime_ns = (out.capture_uptime_ns << 8) | p[i];
    if (out.jpeg_size == 0 || out.jpeg_size > max_jpeg_size)
        throw std::runtime_error("Tamano JPEG fuera del limite");
    return out;
}
inline bool newer_sequence(uint32_t current, uint32_t previous)
{
    const uint32_t delta = current - previous;
    return delta != 0 && delta < 0x80000000u;
}
inline std::array<uint8_t, 4> ack(uint32_t sequence)
{
    return {uint8_t(sequence >> 24), uint8_t(sequence >> 16),
            uint8_t(sequence >> 8), uint8_t(sequence)};
}
} // namespace ccam
