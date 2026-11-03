// SPDX-License-Identifier: GPL-2.0-or-later
#include "ccam.hpp"
#include <iostream>
#include <string>
#include <vector>
#include <functional>

void check(bool ok, const char *message) { if (!ok) throw std::runtime_error(message); }
std::vector<uint8_t> hex(const std::string &text)
{
    std::vector<uint8_t> bytes;
    for (std::size_t i = 0; i < text.size(); i += 2)
        bytes.push_back(uint8_t(std::stoul(text.substr(i, 2), nullptr, 16)));
    return bytes;
}
void rejects(const std::function<void()> &fn)
{
    bool rejected = false;
    try { fn(); } catch (const std::runtime_error &) { rejected = true; }
    check(rejected, "Se acepto una cabecera invalida");
}
int main()
{
    try {
        auto first = hex("4343414d01000018000000040000000100000000075bcd15");
        auto parsed = ccam::parse_header(first.data(), first.size());
        check(parsed.jpeg_size == 4 && parsed.sequence == 1 && parsed.capture_uptime_ns == 123456789ULL, "Vector primero");
        auto last = hex("4343414d0100001800800000ffffffffffffffffffffffff");
        parsed = ccam::parse_header(last.data(), last.size());
        check(parsed.jpeg_size == 8388608 && parsed.sequence == 0xffffffffu && parsed.capture_uptime_ns == 0xffffffffffffffffULL, "Vector maximo");
        for (const std::string &text : {
            "000000000100001800000004000000010000000000000000",
            "4343414d0200001800000004000000010000000000000000",
            "4343414d0100001800000000000000010000000000000000",
            "4343414d0100001800800001000000010000000000000000",
            "4343414d0104001800000004000000010000000000000000",
            "4343414d0100001900000004000000010000000000000000"}) {
            auto bytes = hex(text);
            rejects([&] { ccam::parse_header(bytes.data(), bytes.size()); });
        }
        rejects([&] { ccam::parse_header(first.data(), 23); });
        auto zoom = first;
        zoom[5] = 0x43; // grabando + dual-wide + zoom 2
        check(ccam::parse_header(zoom.data(), zoom.size()).sequence == 1, "Flags zoom v1");
        const auto acknowledgement = ccam::ack(0x01020304u);
        check(acknowledgement == std::array<uint8_t, 4>{1, 2, 3, 4}, "ACK no es big endian");
        check(ccam::newer_sequence(0, 0xffffffffu), "Wrap uint32 no valido");
        check(ccam::newer_sequence(100, 99), "Secuencia creciente no valida");
        check(!ccam::newer_sequence(100, 100), "Secuencia repetida aceptada");
        check(!ccam::newer_sequence(99, 100), "Secuencia anterior aceptada");
        std::cout << "CCAM: 14 comprobaciones aprobadas\n";
        return 0;
    } catch (const std::exception &e) { std::cerr << e.what() << '\n'; return 1; }
}
