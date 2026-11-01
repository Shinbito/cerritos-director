// SPDX-License-Identifier: GPL-2.0-or-later
#include "usbmux.hpp"
#include <windows.h>
#include <xmllite.h>
#include <shlwapi.h>
#include <wrl/client.h>
#include <algorithm>
#include <array>
#include <climits>
#include <cwctype>
#include <limits>
#include <memory>
#include <stdexcept>
#include <utility>

using Microsoft::WRL::ComPtr;
namespace usbmux {
namespace {
constexpr uint32_t max_control_packet = 1024u * 1024u;
constexpr uint32_t plist_message = 8;
constexpr uint32_t request_tag = 1; // Cada peticion abre su propio socket.
void require(bool value, const char *message) { if (!value) throw std::runtime_error(message); }
void checked(HRESULT hr, const char *message) { require(SUCCEEDED(hr), message); }
uint32_t le32(const uint8_t *p)
{
    return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}
void put_le32(uint8_t *p, uint32_t value)
{
    for (unsigned i = 0; i < 4; ++i) p[i] = uint8_t(value >> (8 * i));
}
void wait_ready(SOCKET socket, bool writing, const Cancel &cancel, Deadline deadline)
{
    for (;;) {
        require(!cancel(), "Operacion USB cancelada");
        const auto remaining = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - std::chrono::steady_clock::now()).count();
        require(remaining > 0, "Tiempo de espera USB agotado");
        const auto milliseconds = (std::min)(remaining, int64_t(100));
        timeval timeout{static_cast<long>(milliseconds / 1000), static_cast<long>((milliseconds % 1000) * 1000)};
        fd_set ready, errors;
        FD_ZERO(&ready); FD_SET(socket, &ready);
        FD_ZERO(&errors); FD_SET(socket, &errors);
        const int result = select(0, writing ? nullptr : &ready, writing ? &ready : nullptr, &errors, &timeout);
        require(result != SOCKET_ERROR, "Fallo select de Winsock");
        require(!FD_ISSET(socket, &errors), "Error de conexion USB");
        if (result > 0 && FD_ISSET(socket, &ready)) return;
    }
}
Socket daemon_socket(const Cancel &cancel, Deadline deadline)
{
    Socket socket(::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP));
    require(socket.get() != INVALID_SOCKET, "No se pudo crear socket usbmux");
    u_long nonblocking = 1;
    require(ioctlsocket(socket.get(), FIONBIO, &nonblocking) == 0, "No se pudo configurar socket usbmux");
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(27015);
    if (::connect(socket.get(), reinterpret_cast<const sockaddr *>(&address), sizeof(address)) == SOCKET_ERROR) {
        const int error = WSAGetLastError();
        require(error == WSAEWOULDBLOCK || error == WSAEINPROGRESS || error == WSAEALREADY,
            "Servicio Apple no disponible en 127.0.0.1:27015; revisa Apple Devices y su servicio");
        wait_ready(socket.get(), true, cancel, deadline);
        int pending_error = 0;
        int size = sizeof(pending_error);
        require(getsockopt(socket.get(), SOL_SOCKET, SO_ERROR, reinterpret_cast<char *>(&pending_error), &size) == 0 && pending_error == 0,
            "No se pudo conectar al servicio USB de Apple");
    }
    const BOOL enabled = TRUE;
    setsockopt(socket.get(), IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char *>(&enabled), sizeof(enabled));
    return socket;
}
struct Node {
    std::wstring name;
    std::wstring value;
    std::vector<std::unique_ptr<Node>> children;
};
std::unique_ptr<Node> parse_plist(std::string xml)
{
    require(!xml.empty() && xml.size() <= max_control_packet, "Plist vacio o demasiado grande");
    // Apple/libplist incluyen esta declaracion estandar. Se quita SIN cargar DTD.
    // Cualquier otra DTD, entidad personalizada o subconjunto interno se rechaza.
    const std::string declaration = "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">";
    const auto declaration_at = xml.find(declaration);
    if (declaration_at != std::string::npos && declaration_at < 256) xml.erase(declaration_at, declaration.size());
    ComPtr<IStream> stream;
    stream.Attach(SHCreateMemStream(reinterpret_cast<const BYTE *>(xml.data()), UINT(xml.size())));
    require(bool(stream), "No se pudo crear memoria para plist");
    ComPtr<IXmlReader> reader;
    checked(CreateXmlReader(__uuidof(IXmlReader), reinterpret_cast<void **>(reader.GetAddressOf()), nullptr), "No se pudo crear XmlLite");
    checked(reader->SetProperty(XmlReaderProperty_DtdProcessing, DtdProcessing_Prohibit), "No se pudo bloquear DTD");
    checked(reader->SetInput(stream.Get()), "No se pudo leer plist XML");
    std::unique_ptr<Node> root;
    std::vector<Node *> stack;
    unsigned nodes = 0;
    XmlNodeType type{};
    HRESULT result;
    while ((result = reader->Read(&type)) == S_OK) {
        if (type == XmlNodeType_Element) {
            require(++nodes <= 8192 && stack.size() < 32, "Plist excede limite de estructura");
            const wchar_t *name = nullptr; UINT count = 0;
            checked(reader->GetLocalName(&name, &count), "Nombre XML invalido");
            auto node = std::make_unique<Node>();
            node->name.assign(name, count);
            Node *raw = node.get();
            if (stack.empty()) {
                require(!root, "Mas de una raiz XML");
                root = std::move(node);
            } else stack.back()->children.push_back(std::move(node));
            if (!reader->IsEmptyElement()) stack.push_back(raw);
        } else if (type == XmlNodeType_EndElement) {
            require(!stack.empty(), "Cierre XML inesperado");
            stack.pop_back();
        } else if (type == XmlNodeType_Text || type == XmlNodeType_CDATA ||
                   type == XmlNodeType_Whitespace || type == XmlNodeType_SignificantWhitespace) {
            if (!stack.empty() && (stack.back()->name == L"key" || stack.back()->name == L"string" || stack.back()->name == L"integer")) {
                const wchar_t *value = nullptr; UINT count = 0;
                checked(reader->GetValue(&value, &count), "Texto XML invalido");
                require(stack.back()->value.size() + count <= 65536, "Texto plist demasiado largo");
                stack.back()->value.append(value, count);
            }
        }
    }
    checked(result, "Plist XML invalido o con DTD no permitida");
    require(root && stack.empty() && root->name == L"plist" && root->children.size() == 1 && root->children[0]->name == L"dict", "Raiz plist no compatible");
    return std::move(root->children[0]);
}
const Node *get(const Node *dict, const wchar_t *key)
{
    if (!dict || dict->name != L"dict") return nullptr;
    require(dict->children.size() % 2 == 0, "Diccionario plist incompleto");
    const Node *found = nullptr;
    for (std::size_t i = 0; i < dict->children.size(); i += 2) {
        require(dict->children[i]->name == L"key", "Clave plist invalida");
        if (dict->children[i]->value == key) {
            require(!found, "Clave plist repetida");
            found = dict->children[i + 1].get();
        }
    }
    return found;
}
uint32_t number(const Node *node)
{
    require(node && node->name == L"integer" && !node->value.empty(), "Numero plist ausente");
    uint64_t value = 0;
    for (wchar_t digit : node->value) {
        require(digit >= L'0' && digit <= L'9', "Numero plist invalido");
        value = value * 10 + uint64_t(digit - L'0');
        require(value <= (std::numeric_limits<uint32_t>::max)(), "Numero plist fuera de rango");
    }
    return uint32_t(value);
}
std::string serial(const Node *node)
{
    require(node && node->name == L"string" && !node->value.empty() && node->value.size() <= 128, "UDID no valido");
    std::string result;
    for (wchar_t ch : node->value) {
        require((ch >= L'0' && ch <= L'9') || (ch >= L'a' && ch <= L'z') ||
            (ch >= L'A' && ch <= L'Z') || ch == L'-', "Caracter no valido en UDID");
        result.push_back(char(ch >= L'A' && ch <= L'Z' ? ch + (L'a' - L'A') : ch));
    }
    if (result.size() == 24) result.insert(8, "-");
    return result;
}
struct Reply { uint32_t message; std::vector<uint8_t> payload; };
Reply request(SOCKET socket, const std::string &xml, const Cancel &cancel, Deadline deadline)
{
    std::array<uint8_t, 16> header{};
    put_le32(header.data(), uint32_t(header.size() + xml.size()));
    put_le32(header.data() + 4, 1);
    put_le32(header.data() + 8, plist_message);
    put_le32(header.data() + 12, request_tag);
    write_exact(socket, header.data(), header.size(), cancel, deadline);
    write_exact(socket, xml.data(), xml.size(), cancel, deadline);
    read_exact(socket, header.data(), header.size(), cancel, deadline);
    const uint32_t size = le32(header.data());
    const uint32_t version = le32(header.data() + 4);
    const uint32_t message = le32(header.data() + 8);
    require(size >= header.size() && size <= max_control_packet && le32(header.data() + 12) == request_tag,
        "Cabecera usbmux no valida");
    require((version == 1 && message == plist_message) || (version <= 1 && message == 1), "Respuesta usbmux no compatible; se requiere protocolo plist v1");
    Reply reply{message, std::vector<uint8_t>(size - header.size())};
    read_exact(socket, reply.payload.data(), reply.payload.size(), cancel, deadline);
    return reply;
}
} // namespace
Deadline after_ms(int milliseconds) { return std::chrono::steady_clock::now() + std::chrono::milliseconds(milliseconds); }
void read_exact(SOCKET socket, void *buffer, std::size_t length, const Cancel &cancel, Deadline deadline)
{
    auto *data = static_cast<char *>(buffer);
    while (length) {
        wait_ready(socket, false, cancel, deadline);
        const int received = recv(socket, data, int((std::min)(length, std::size_t(INT_MAX))), 0);
        if (received == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK) continue;
        require(received > 0, "Conexion USB cerrada o interrumpida");
        data += received; length -= std::size_t(received);
    }
}
void write_exact(SOCKET socket, const void *buffer, std::size_t length, const Cancel &cancel, Deadline deadline)
{
    auto *data = static_cast<const char *>(buffer);
    while (length) {
        wait_ready(socket, true, cancel, deadline);
        const int sent = send(socket, data, int((std::min)(length, std::size_t(INT_MAX))), 0);
        if (sent == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK) continue;
        require(sent > 0, "No se pudo enviar al iPhone");
        data += sent; length -= std::size_t(sent);
    }
}
std::string make_request(const char *message, uint32_t device_id, uint16_t port)
{
    // message es interno (ListDevices o Connect), nunca una cadena de la interfaz.
    std::string xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict>"
        "<key>ClientVersionString</key><string>CerritosUSB 0.1.0</string>"
        "<key>ProgName</key><string>CerritosOBS</string>"
        "<key>kLibUSBMuxVersion</key><integer>3</integer><key>MessageType</key><string>";
    xml += message;
    xml += "</string>";
    if (device_id) {
        xml += "<key>DeviceID</key><integer>" + std::to_string(device_id) + "</integer>";
        // El entero plist contiene htons(port), como libusbmuxd upstream.
        xml += "<key>PortNumber</key><integer>" + std::to_string(htons(port)) + "</integer>";
    }
    return xml + "</dict></plist>";
}
std::vector<Device> parse_device_list(const std::string &xml)
{
    const auto root = parse_plist(xml);
    const Node *list = get(root.get(), L"DeviceList");
    require(list && list->name == L"array", "Apple no devolvio DeviceList; se requiere usbmux plist v1");
    std::vector<Device> result;
    for (const auto &entry : list->children) {
        const Node *props = get(entry.get(), L"Properties");
        const Node *connection = get(props, L"ConnectionType");
        // Nunca usar la entrada Network, incluso si tiene el mismo UDID.
        if (!connection || connection->name != L"string" || connection->value != L"USB") continue;
        const Node *id_node = get(props, L"DeviceID");
        if (!id_node) id_node = get(entry.get(), L"DeviceID");
        const uint32_t id = number(id_node);
        require(id != 0, "DeviceID USB invalido");
        Device device{id, serial(get(props, L"SerialNumber"))};
        if (std::none_of(result.begin(), result.end(), [&](const Device &other) { return other.udid == device.udid; }))
            result.push_back(std::move(device));
    }
    std::sort(result.begin(), result.end(), [](const Device &a, const Device &b) { return a.udid.compare(b.udid) < 0; });
    return result;
}
std::vector<Device> list_usb_devices(const Cancel &cancel)
{
    const auto deadline = after_ms(1500);
    auto socket = daemon_socket(cancel, deadline);
    auto reply = request(socket.get(), make_request("ListDevices"), cancel, deadline);
    require(reply.message == plist_message, "El servicio Apple no admite ListDevices plist v1");
    return parse_device_list(std::string(reply.payload.begin(), reply.payload.end()));
}
Socket connect_device(uint32_t device_id, uint16_t port, const Cancel &cancel)
{
    require(device_id != 0, "Selecciona un iPhone USB");
    const auto deadline = after_ms(1500);
    auto socket = daemon_socket(cancel, deadline);
    auto reply = request(socket.get(), make_request("Connect", device_id, port), cancel, deadline);
    uint32_t result = 0;
    if (reply.message == 1) {
        require(reply.payload.size() == 4, "Resultado usbmux incompleto");
        result = le32(reply.payload.data());
    } else {
        const auto root = parse_plist(std::string(reply.payload.begin(), reply.payload.end()));
        const Node *type = get(root.get(), L"MessageType");
        require(type && type->name == L"string" && type->value == L"Result", "Resultado Connect no valido");
        result = number(get(root.get(), L"Number"));
    }
    if (result != 0) throw std::runtime_error("Apple rechazo Connect (codigo " + std::to_string(result) + "). Abre la app Cerritos en el iPhone y pulsa Iniciar");
    return socket; // Desde aqui, el mismo socket es el tunel al puerto del iPhone.
}
} // namespace usbmux
