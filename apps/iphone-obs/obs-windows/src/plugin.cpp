// SPDX-License-Identifier: GPL-2.0-or-later
#include "usbmux.hpp"
#include "ccam.hpp"
#include "wic_decoder.hpp"
#include <obs-module.h>
#include <util/platform.h>
#include <atomic>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <thread>
#include <utility>

OBS_DECLARE_MODULE()
MODULE_EXPORT const char *obs_module_description(void)
{
    return "Cerritos iPhone USB: receptor nativo CCAM v1 por usbmux de Apple";
}
namespace {
void set_info(obs_property_t *property, const char *text)
{
#if LIBOBS_API_MAJOR_VER >= 28
    obs_property_set_description(property, text);
#else
    obs_property_set_long_description(property, text);
#endif
}
void add_info(obs_properties_t *properties, const char *name, const char *label, const char *text)
{
#if LIBOBS_API_MAJOR_VER >= 28
    (void)label;
    obs_properties_add_text(properties, name, text, OBS_TEXT_INFO);
#else
    // OBS 25-27: estado/ayuda en el tooltip de este campo deshabilitado.
    auto *property = obs_properties_add_text(properties, name, label, OBS_TEXT_DEFAULT);
    obs_property_set_enabled(property, false);
    obs_property_set_long_description(property, text);
#endif
}
class ComApartment {
public:
    ComApartment()
    {
        const HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        if (FAILED(hr)) throw std::runtime_error("No se pudo iniciar COM en el hilo receptor");
        initialized_ = true;
    }
    ~ComApartment() { if (initialized_) CoUninitialize(); }
private:
    bool initialized_ = false;
};
std::mutex lease_mutex;
std::set<std::string> leased_devices;
class DeviceLease {
public:
    explicit DeviceLease(const std::string &udid) : udid_(udid)
    {
        std::lock_guard<std::mutex> lock(lease_mutex);
        acquired_ = leased_devices.insert(udid_).second;
    }
    ~DeviceLease()
    {
        if (acquired_) { std::lock_guard<std::mutex> lock(lease_mutex); leased_devices.erase(udid_); }
    }
    explicit operator bool() const { return acquired_; }
private:
    std::string udid_;
    bool acquired_ = false;
};
class Source {
public:
    explicit Source(obs_source_t *source) : source_(source) {}
    ~Source() { stop(); }
    void start()
    {
        try {
            discovery_ = std::thread([this] { discovery_loop(); });
            receiver_ = std::thread([this] { receive_loop(); });
        } catch (...) { stop(); throw; }
    }
    void stop() noexcept
    {
        stopping_.store(true);
        wake_.notify_all();
        if (discovery_.joinable()) discovery_.join();
        if (receiver_.joinable()) receiver_.join();
    }
    void update(obs_data_t *settings)
    {
        const std::string udid = obs_data_get_string(settings, "udid");
        const bool enabled = obs_data_get_bool(settings, "enabled");
        {
            std::lock_guard<std::mutex> lock(mutex_);
            if (udid_ == udid && enabled_ == enabled) return;
            udid_ = udid;
            enabled_ = enabled;
            ++revision_;
        }
        wake_.notify_all();
    }
    void refresh()
    {
        scan_requested_.store(true);
        wake_.notify_all();
    }
    void fill_properties(obs_properties_t *properties)
    {
        auto *list = obs_properties_get(properties, "udid");
        std::string status;
        {
            std::lock_guard<std::mutex> lock(mutex_);
            bool found = udid_.empty();
            for (const auto &device : devices_) {
                const std::string label = "Apple USB - " + device.udid;
                obs_property_list_add_string(list, label.c_str(), device.udid.c_str());
                if (device.udid == udid_) found = true;
            }
            if (!found) {
                const std::string label = "No conectado por USB - " + udid_;
                const auto index = obs_property_list_add_string(list, label.c_str(), udid_.c_str());
                obs_property_list_item_disable(list, index, true);
            }
            status = status_;
            if (!discovery_error_.empty()) status += "\nDeteccion USB: " + discovery_error_;
            status += "\nEntradas USB enumeradas: " + std::to_string(devices_.size());
        }
        // Solo texto propio/UDID alfanumerico; no se incluye XML ni imagen en la interfaz.
        set_info(obs_properties_get(properties, "status"), status.c_str());
    }
private:
    void notify_properties()
    {
        if (!stopping_.load()) obs_source_update_properties(source_);
    }
    void status(std::string value)
    {
        bool changed = false;
        {
            std::lock_guard<std::mutex> lock(mutex_);
            if (status_ != value) { status_ = std::move(value); changed = true; }
        }
        if (changed) notify_properties();
    }
    void pause_for(int milliseconds, uint64_t revision)
    {
        std::unique_lock<std::mutex> lock(mutex_);
        wake_.wait_for(lock, std::chrono::milliseconds(milliseconds), [&] {
            return stopping_.load() || revision_.load() != revision;
        });
    }
    void discovery_loop() noexcept
    {
        try {
            ComApartment apartment;
            while (!stopping_.load()) {
                std::vector<usbmux::Device> devices;
                std::string error;
                try { devices = usbmux::list_usb_devices([this] { return stopping_.load(); }); }
                catch (const std::exception &e) { error = e.what(); }
                if (stopping_.load()) break;
                bool changed;
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    changed = devices_ != devices || discovery_error_ != error;
                    devices_ = std::move(devices);
                    discovery_error_ = std::move(error);
                }
                wake_.notify_all();
                if (changed) notify_properties();
                std::unique_lock<std::mutex> lock(mutex_);
                wake_.wait_for(lock, std::chrono::seconds(2), [this] {
                    return stopping_.load() || scan_requested_.load();
                });
                scan_requested_.store(false);
            }
        } catch (const std::exception &e) { status(std::string("Error de deteccion: ") + e.what()); }
        catch (...) { status("Error inesperado de deteccion USB"); }
    }
    void receive_loop() noexcept
    {
        try {
            ComApartment apartment;
            WicDecoder decoder;
            while (!stopping_.load()) {
                uint64_t revision;
                std::string udid;
                uint32_t device_id = 0;
                bool enabled;
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    revision = revision_.load(); udid = udid_; enabled = enabled_;
                    for (const auto &device : devices_) if (device.udid == udid) { device_id = device.id; break; }
                }
                const usbmux::Cancel cancel = [this, revision] {
                    return stopping_.load() || revision_.load() != revision;
                };
                if (!enabled || udid.empty() || device_id == 0) {
                    obs_source_output_video(source_, nullptr);
                    status(!enabled ? "Recepcion desactivada." : udid.empty()
                        ? "Selecciona el UDID del iPhone conectado por USB."
                        : "Esperando el iPhone elegido por USB; no se usara otro telefono ni una entrada Wi-Fi.");
                    pause_for(300, revision);
                    continue;
                }
                try {
                    DeviceLease lease(udid);
                    if (!lease) throw std::runtime_error("Este iPhone ya esta en otra fuente Cerritos. Reutiliza esa fuente con Agregar existente.");
                    status("Conectando por USB. Abre Cerritos Camera en el iPhone y pulsa Iniciar.");
                    // Revalidar UDID justo antes de Connect; no confiar en un DeviceID viejo del cache.
                    const auto live_devices = usbmux::list_usb_devices(cancel);
                    device_id = 0;
                    for (const auto &live : live_devices) if (live.udid == udid) { device_id = live.id; break; }
                    if (!device_id) throw std::runtime_error("El iPhone elegido ya no esta conectado por USB");
                    auto socket = usbmux::connect_device(device_id, ccam::device_port, cancel);
                    bool have_sequence = false;
                    uint32_t previous_sequence = 0;
                    while (!cancel()) {
                        std::array<uint8_t, ccam::header_size> bytes{};
                        // Cada lectura TCP puede traer solo una parte de la cabecera/cuerpo.
                        auto deadline = usbmux::after_ms(2000);
                        usbmux::read_exact(socket.get(), bytes.data(), bytes.size(), cancel, deadline);
                        const auto header = ccam::parse_header(bytes.data(), bytes.size());
                        if (have_sequence && !ccam::newer_sequence(header.sequence, previous_sequence))
                            throw std::runtime_error("Secuencia CCAM repetida o atrasada");
                        std::vector<uint8_t> jpeg(header.jpeg_size);
                        usbmux::read_exact(socket.get(), jpeg.data(), jpeg.size(), cancel, deadline);
                        if (cancel()) break;
                        auto image = decoder.decode(jpeg);
                        if (cancel()) break;
                        obs_source_frame frame{};
                        frame.format = VIDEO_FORMAT_BGRA;
                        frame.width = image.width; frame.height = image.height;
                        frame.linesize[0] = image.width * 4;
                        frame.data[0] = image.pixels.data();
                        frame.full_range = true;
                        frame.flip = false;
                        // capture_uptime_ns viene de OTRO reloj; nunca se usa para timestamp OBS.
                        frame.timestamp = os_gettime_ns();
                        obs_source_output_video(source_, &frame);
                        // OBS copia el frame sincronamente; ahora es seguro liberar pixels y confirmar.
                        const auto acknowledgement = ccam::ack(header.sequence);
                        usbmux::write_exact(socket.get(), acknowledgement.data(), acknowledgement.size(), cancel, usbmux::after_ms(500));
                        previous_sequence = header.sequence; have_sequence = true;
                        status("Recibiendo video del iPhone por USB. CCAM v1 / JPEG / sin audio.");
                    }
                } catch (const std::exception &e) {
                    if (!cancel()) status(std::string("Sin video: ") + e.what() + ". Reintentando...");
                }
                obs_source_output_video(source_, nullptr);
                if (!cancel()) pause_for(1000, revision);
            }
        } catch (const std::exception &e) { status(std::string("Receptor detenido: ") + e.what()); }
        catch (...) { status("Receptor detenido por error inesperado"); }
        obs_source_output_video(source_, nullptr);
    }
    obs_source_t *source_;
    std::atomic<bool> stopping_{false};
    std::atomic<bool> scan_requested_{false};
    std::atomic<uint64_t> revision_{1};
    std::mutex mutex_;
    std::condition_variable wake_;
    std::string udid_;
    bool enabled_ = true;
    std::vector<usbmux::Device> devices_;
    std::string discovery_error_;
    std::string status_ = "Consultando el servicio USB de Apple...";
    std::thread discovery_;
    std::thread receiver_;
};
const char *source_name(void *) { return "Cerritos iPhone USB (nativo)"; }
void *create_source(obs_data_t *settings, obs_source_t *source)
{
    try {
        auto instance = std::make_unique<Source>(source);
        instance->update(settings);
        obs_source_set_async_unbuffered(source, true);
        instance->start();
        return instance.release();
    } catch (const std::exception &e) { blog(LOG_ERROR, "[CerritosUSB] No se pudo crear fuente: %s", e.what()); }
    catch (...) { blog(LOG_ERROR, "[CerritosUSB] No se pudo crear fuente"); }
    return nullptr;
}
void destroy_source(void *data) { delete static_cast<Source *>(data); }
void update_source(void *data, obs_data_t *settings)
{
    try { if (data) static_cast<Source *>(data)->update(settings); }
    catch (const std::exception &e) { blog(LOG_ERROR, "[CerritosUSB] Error de configuracion: %s", e.what()); }
}
void defaults(obs_data_t *settings)
{
    obs_data_set_default_string(settings, "udid", "");
    obs_data_set_default_bool(settings, "enabled", true);
}
bool refresh_clicked(obs_properties_t *properties, obs_property_t *, void *data)
{
    if (data) static_cast<Source *>(data)->refresh();
    set_info(obs_properties_get(properties, "status"), "Actualizando dispositivos USB en segundo plano...");
    return true;
}
obs_properties_t *properties(void *data)
{
    auto *props = obs_properties_create();
    add_info(props, "help", "Ayuda (deja el cursor para ver detalle)", "Requiere nuestra app Cerritos Camera abierta en el iPhone, cable USB de datos, confianza y soporte de dispositivos Apple en Windows. No usa Camo. Cada fuente elige un UDID USB.");
    obs_properties_add_bool(props, "enabled", "Recibir video del iPhone");
    auto *list = obs_properties_add_list(props, "udid", "iPhone / dispositivo Apple USB", OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_STRING);
    obs_property_list_add_string(list, "Selecciona un iPhone USB", "");
    obs_properties_add_button2(props, "refresh", "Actualizar dispositivos USB", refresh_clicked, data);
    add_info(props, "status", "Estado (deja el cursor para ver detalle)", "Crea la fuente para iniciar la deteccion USB.");
    try { if (data) static_cast<Source *>(data)->fill_properties(props); }
    catch (const std::exception &e) { set_info(obs_properties_get(props, "status"), e.what()); }
    return props;
}
} // namespace
bool obs_module_load(void)
{
    WSADATA winsock{};
    if (WSAStartup(MAKEWORD(2, 2), &winsock) != 0) return false;
    obs_source_info info{};
    info.id = "cerritos_iphone_usb";
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_ASYNC_VIDEO | OBS_SOURCE_DO_NOT_DUPLICATE;
    info.get_name = source_name;
    info.create = create_source;
    info.destroy = destroy_source;
    info.update = update_source;
    info.get_defaults = defaults;
    info.get_properties = properties;
    info.icon_type = OBS_ICON_TYPE_CAMERA;
    obs_register_source(&info);
    blog(LOG_INFO, "[CerritosUSB] Receptor nativo 0.1.0 cargado (CCAM v1, USB, JPEG, sin audio)");
    return true;
}
void obs_module_unload(void) { WSACleanup(); }
