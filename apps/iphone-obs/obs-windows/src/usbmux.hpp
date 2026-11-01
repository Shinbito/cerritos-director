// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
// Winsock debe incluirse antes que windows.h / OBS.
#include <winsock2.h>
#include <ws2tcpip.h>
#include <chrono>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace usbmux {
using Cancel = std::function<bool()>;
using Deadline = std::chrono::steady_clock::time_point;
class Socket {
public:
    explicit Socket(SOCKET value = INVALID_SOCKET) noexcept : value_(value) {}
    ~Socket() { if (value_ != INVALID_SOCKET) closesocket(value_); }
    Socket(const Socket &) = delete;
    Socket &operator=(const Socket &) = delete;
    Socket(Socket &&other) noexcept : value_(other.value_) { other.value_ = INVALID_SOCKET; }
    SOCKET get() const noexcept { return value_; }
private:
    SOCKET value_;
};
struct Device {
    uint32_t id;
    std::string udid;
    bool operator==(const Device &other) const { return id == other.id && udid == other.udid; }
};
Deadline after_ms(int milliseconds);
void read_exact(SOCKET socket, void *data, std::size_t length, const Cancel &cancel, Deadline deadline);
void write_exact(SOCKET socket, const void *data, std::size_t length, const Cancel &cancel, Deadline deadline);
std::vector<Device> list_usb_devices(const Cancel &cancel);
Socket connect_device(uint32_t device_id, uint16_t port, const Cancel &cancel);
// Funciones separadas para pruebas de protocolo en Windows, sin teléfono.
std::vector<Device> parse_device_list(const std::string &xml);
std::string make_request(const char *message, uint32_t device_id = 0, uint16_t port = 0);
} // namespace usbmux
