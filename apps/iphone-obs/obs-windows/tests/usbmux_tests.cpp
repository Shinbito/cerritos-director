// SPDX-License-Identifier: GPL-2.0-or-later
#include "usbmux.hpp"
#include <windows.h>
#include <iostream>
#include <stdexcept>
#include <functional>

void check(bool ok, const char *message) { if (!ok) throw std::runtime_error(message); }
void rejects(const std::function<void()> &fn)
{
    bool rejected = false;
    try { fn(); } catch (const std::runtime_error &) { rejected = true; }
    check(rejected, "Parser acepto plist invalido");
}
std::string plist(const std::string &inside)
{
    return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
        "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">"
        "<plist version=\"1.0\"><dict><key>DeviceList</key><array>" + inside + "</array></dict></plist>";
}
std::string entry(const char *type, unsigned id, const char *serial)
{
    return "<dict><key>Properties</key><dict><key>DeviceID</key><integer>" + std::to_string(id) +
        "</integer><key>ConnectionType</key><string>" + type + "</string><key>SerialNumber</key><string>" +
        serial + "</string></dict></dict>";
}
int main()
{
    const HRESULT initialized = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(initialized)) return 1;
    int result = 0;
    try {
        const auto devices = usbmux::parse_device_list(plist(
            entry("Network", 8, "000080300000000000000001") +
            entry("USB", 9, "000080300000000000000001") +
            entry("USB", 10, "ABCDEF0123456789012345678901234567890123") +
            entry("USB", 11, "000080300000000000000001")));
        check(devices.size() == 2, "Network mezclado con USB o UDID repetido");
        check(devices[0].id == 9 && devices[0].udid == "00008030-0000000000000001", "Normalizacion UDID/USB incorrecta");
        check(devices[1].id == 10 && devices[1].udid == "abcdef0123456789012345678901234567890123", "UDID clasico incorrecto");
        check(usbmux::parse_device_list(plist(entry("Network", 7, "abc"))).empty(), "Se acepto Wi-Fi");
        check(usbmux::parse_device_list(plist(entry("", 7, "abc"))).empty(), "Se acepto tipo desconocido");
        rejects([&] { usbmux::parse_device_list(plist(entry("USB", 0, "abc"))); });
        rejects([&] { usbmux::parse_device_list(plist(entry("USB", 7, "bad&lt;udid"))); });
        rejects([&] { usbmux::parse_device_list("<plist><dict>"); });
        rejects([&] { usbmux::parse_device_list(std::string(1024 * 1024 + 1, 'x')); });
        rejects([&] { usbmux::parse_device_list("<!DOCTYPE plist [<!ENTITY x SYSTEM 'file:///C:/Windows/win.ini'>]><plist><dict/></plist>"); });
        const auto connect = usbmux::make_request("Connect", 9, 2345);
        check(connect.find("<key>PortNumber</key><integer>10505</integer>") != std::string::npos, "PortNumber debe contener htons(2345)");
        check(connect.find("<key>DeviceID</key><integer>9</integer>") != std::string::npos, "DeviceID no enviado");
        check(usbmux::parse_device_list(plist("")).empty(), "Lista vacia incorrecta");
        std::cout << "usbmux: 13 comprobaciones aprobadas\n";
    } catch (const std::exception &e) { std::cerr << e.what() << '\n'; result = 1; }
    CoUninitialize();
    return result;
}
