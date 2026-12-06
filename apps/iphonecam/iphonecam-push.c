// iphonecam-push: copia videos al iPhone por cable USB, dentro de la carpeta
// Documentos de una app con "compartir archivos" (por defecto VLC), visible en la app Archivos.
//
// Uso: iphonecam-push <bundle_id> <carpeta_remota> <archivo>...
//      iphonecam-push --list <bundle_id> <carpeta_remota>   -> "FILE <tamaño> <nombre>" por archivo
// Salida por línea: "OK nombre", "SKIP nombre" (ya estaba), "ERR mensaje".
// Códigos de salida: 0 bien, 1 error de copia, 2 sin iPhone por cable, 3 app no instalada / sin acceso,
//                    4 no hay espacio en el iPhone ("NOSPACE <tamaño> <libre> nombre").
// Ambos modos imprimen "FREE <bytes libres en el iPhone>".

#include <libimobiledevice/libimobiledevice.h>
#include <libimobiledevice/house_arrest.h>
#include <libimobiledevice/afc.h>
#include <plist/plist.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <libgen.h>

static long long remote_size(afc_client_t afc, const char *path) {
    char **info = NULL;
    if (afc_get_file_info(afc, path, &info) != AFC_E_SUCCESS || !info) return -1;
    long long size = -1;
    for (int i = 0; info[i] && info[i + 1]; i += 2)
        if (strcmp(info[i], "st_size") == 0) size = atoll(info[i + 1]);
    afc_dictionary_free(info);
    return size;
}

// Se deja siempre este margen libre para no llenar el iPhone por completo.
#define DEFAULT_RESERVE (300LL * 1024 * 1024)
static long long RESERVE = DEFAULT_RESERVE;   // IPHONECAM_RESERVE=<bytes> lo cambia (solo para pruebas)
static long long free_now = -1;

static long long free_bytes(afc_client_t afc) {
    char *v = NULL;
    if (afc_get_device_info_key(afc, "FSFreeBytes", &v) != AFC_E_SUCCESS || !v) return -1;
    long long n = atoll(v); free(v);
    return n;
}

// 0 copiado/ya estaba, 1 error, 2 no cabe
static int push_file(afc_client_t afc, const char *local, const char *remote_dir) {
    char tmp[4096]; strncpy(tmp, local, sizeof tmp - 1); tmp[sizeof tmp - 1] = 0;
    const char *name = basename(tmp);
    struct stat st;
    if (stat(local, &st) != 0) { printf("ERR no existe %s\n", local); return 1; }

    char dest[4096], part[4200];
    snprintf(dest, sizeof dest, "%s/%s", remote_dir, name);
    snprintf(part, sizeof part, "%s.part", dest);
    long long existing = remote_size(afc, dest);
    if (existing == (long long)st.st_size) { printf("SKIP %s\n", name); fflush(stdout); return 0; }
    if (free_now >= 0 && (long long)st.st_size + RESERVE > free_now + (existing > 0 ? existing : 0)) {
        printf("NOSPACE %lld %lld %s\n", (long long)st.st_size, free_now, name); fflush(stdout); return 2;
    }

    FILE *f = fopen(local, "rb");
    if (!f) { printf("ERR no se pudo leer %s\n", name); return 1; }
    uint64_t h = 0;
    if (afc_file_open(afc, part, AFC_FOPEN_WRONLY, &h) != AFC_E_SUCCESS) {
        fclose(f); printf("ERR no se pudo crear %s en el iPhone\n", name); return 1;
    }
    static char buf[1 << 20];
    size_t n; int ok = 1;
    while (ok && (n = fread(buf, 1, sizeof buf, f)) > 0) {
        size_t off = 0;
        while (off < n) {
            uint32_t w = 0;
            if (afc_file_write(afc, h, buf + off, (uint32_t)(n - off), &w) != AFC_E_SUCCESS || w == 0) { ok = 0; break; }
            off += w;
        }
    }
    fclose(f);
    afc_file_close(afc, h);
    if (!ok) {
        afc_remove_path(afc, part);
        free_now = free_bytes(afc);
        if (free_now >= 0 && (long long)st.st_size + RESERVE > free_now) {
            printf("NOSPACE %lld %lld %s\n", (long long)st.st_size, free_now, name); fflush(stdout); return 2;
        }
        printf("ERR copia interrumpida %s\n", name); return 1;
    }
    afc_remove_path(afc, dest);
    if (afc_rename_path(afc, part, dest) != AFC_E_SUCCESS) { printf("ERR no se pudo renombrar %s\n", name); return 1; }
    free_now = free_bytes(afc);
    printf("OK %s\n", name); fflush(stdout);
    return 0;
}

int main(int argc, char **argv) {
    int list_mode = argc > 1 && strcmp(argv[1], "--list") == 0;
    if (list_mode) { argv++; argc--; }
    if (argc < 3) { fprintf(stderr, "uso: %s <bundle_id> <carpeta_remota> <archivo>...\n", argv[0]); return 64; }
    const char *bundle = argv[1];
    const char *r = getenv("IPHONECAM_RESERVE");
    if (r && *r && atoll(r) > 0) RESERVE = atoll(r);

    idevice_t dev = NULL;
    if (idevice_new_with_options(&dev, NULL, IDEVICE_LOOKUP_USBMUX) != IDEVICE_E_SUCCESS) {
        printf("ERR no hay iPhone conectado por cable\n"); return 2;
    }
    house_arrest_client_t ha = NULL;
    if (house_arrest_client_start_service(dev, &ha, "iphonecam") != HOUSE_ARREST_E_SUCCESS) {
        printf("ERR el iPhone no responde (¿desbloqueado y en \"Confiar\"?)\n"); idevice_free(dev); return 2;
    }
    plist_t res = NULL;
    house_arrest_send_command(ha, "VendDocuments", bundle);
    house_arrest_get_result(ha, &res);
    plist_t err = res ? plist_dict_get_item(res, "Error") : NULL;
    if (!res || err) {
        char *e = NULL; if (err) plist_get_string_val(err, &e);
        printf("ERR la app %s no está instalada en el iPhone (%s)\n", bundle, e ? e : "sin respuesta");
        free(e); if (res) plist_free(res); house_arrest_client_free(ha); idevice_free(dev); return 3;
    }
    plist_free(res);

    afc_client_t afc = NULL;
    if (afc_client_new_from_house_arrest_client(ha, &afc) != AFC_E_SUCCESS) {
        printf("ERR sin acceso a archivos de la app\n"); house_arrest_client_free(ha); idevice_free(dev); return 3;
    }
    char dir[1024];
    snprintf(dir, sizeof dir, "/Documents/%s", argv[2]);
    afc_make_directory(afc, dir);
    free_now = free_bytes(afc);
    printf("FREE %lld\n", free_now);
    printf("RESERVE %lld\n", RESERVE);

    if (list_mode) {
        char **entries = NULL;
        if (afc_read_directory(afc, dir, &entries) == AFC_E_SUCCESS && entries) {
            for (int i = 0; entries[i]; i++) {
                const char *n = entries[i];
                size_t len = strlen(n);
                if (!strcmp(n, ".") || !strcmp(n, "..") || (len > 5 && !strcmp(n + len - 5, ".part"))) continue;
                char path[2048]; snprintf(path, sizeof path, "%s/%s", dir, n);
                printf("FILE %lld %s\n", remote_size(afc, path), n);
            }
            afc_dictionary_free(entries);
        }
        afc_client_free(afc); house_arrest_client_free(ha); idevice_free(dev);
        return 0;
    }

    int failed = 0, nospace = 0;
    for (int i = 3; i < argc; i++) {
        int r = push_file(afc, argv[i], dir);
        if (r == 1) failed = 1;
        if (r == 2) nospace = 1;
    }

    afc_client_free(afc);
    house_arrest_client_free(ha);
    idevice_free(dev);
    return failed ? 1 : (nospace ? 4 : 0);
}
