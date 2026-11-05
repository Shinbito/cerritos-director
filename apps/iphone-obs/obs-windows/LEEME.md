# Cerritos iPhone USB — fuente nativa para OBS de Windows

Prototipo 0.1.0. **Esta entrega contiene código fuente. No contiene una DLL compilada ni se ha probado en OBS con un iPhone real.** Debe compilarse localmente y comprobarse antes de usarlo en un partido.

Recibe video de nuestra app **Cerritos Cámara** para iOS por el cable USB. No necesita Camo, EpocCam, Python, iproxy, libusbmuxd ni libplist. Sí necesita el soporte de dispositivos Apple en Windows y nuestra app instalada, firmada y abierta en el iPhone. La app iOS está en la carpeta hermana ../ios del paquete completo; instalarla requiere el procedimiento de Xcode que allí se documenta.

## Qué implementa

- Fuente propia de OBS: **Cerritos iPhone USB (nativo)**, identificador cerritos_iphone_usb.
- Cliente del servicio usbmux de Apple en **127.0.0.1:27015**, protocolo plist v1. Consulta ListDevices, acepta exclusivamente ConnectionType=USB y conserva el UDID elegido para cada fuente.
- Túnel Connect al puerto **2345 del iPhone**. La identidad se vuelve a consultar antes de conectar. No cambia al primer teléfono disponible ni usa entradas Network/Wi-Fi.
- Recepción CCAM v1, cabecera BE de 24 bytes y JPEG de hasta 8 MiB. Decodificación por WIC de Windows a BGRA y entrega de video asíncrono a libobs. No captura audio.
- ACK de secuencia BE de 4 bytes después de entregar cada cuadro a OBS. La app conserva un solo cuadro pendiente de ACK y descarta capturas mientras espera. No se mantiene una cola de video en este receptor.
- Reconexión al mismo UDID, lectura de TCP por partes, tiempos de espera cancelables y cierre de hilos/sockets al quitar la fuente. Detección USB en un hilo separado de la recepción.
- Un iPhone por fuente. Si intentas abrir el mismo UDID desde dos fuentes, la segunda espera y muestra que debes reutilizar la fuente existente.

La app apunta a **720p y 15 FPS** para esta primera versión. El receptor limita también la imagen decodificada a 1920 por 1080 píxeles totales, incluida orientación vertical, para evitar asignaciones grandes con un JPEG comprimido pequeño. La orientación ya debe venir aplicada a los píxeles. No interpreta EXIF.

El timestamp para OBS sale de **os_gettime_ns() en el PC**. El uptime del iPhone solo se analiza como metadato del protocolo. Este prototipo no mide la latencia de ida ni garantiza sincronía entre varios iPhones; hay que medir y ajustar retardos en OBS.

## Requisitos de Windows

1. OBS Studio de 64 bits y un SDK/libobs que corresponda a la versión de OBS que realmente usarás.
2. Visual Studio 2022 con **Desarrollo para el escritorio con C++**, Windows 10/11 SDK y CMake 3.24 o posterior. No se usa Qt ni frontend API de OBS.
3. Soporte Apple Mobile Device de **Apple Devices** o una instalación compatible de iTunes. El servicio Apple debe atender usbmux localmente en el puerto 27015.
4. Cable con datos, iPhone desbloqueado y relación de confianza con el PC. Comprueba primero que Apple Devices reconoce el iPhone por cable.
5. Nuestra app iOS firmada e instalada en ese iPhone, abierta y con permiso de cámara.

En este PC se observó **OBS 25.0.8 x64** en una instalación personalizada. Una DLL compilada con un SDK moderno no se debe suponer compatible con ese OBS. El código usa una alternativa de ayuda/estado para SDK 25–27, donde OBS_TEXT_INFO no existe. Eso no reemplaza compilar y probar con el SDK objetivo. No se ha actualizado ni modificado OBS en este trabajo.

## Compilar localmente

Abre una terminal de desarrollador x64 de Visual Studio en esta carpeta. La instalación normal de OBS no incluye necesariamente los headers y la import library del SDK. Prepara un SDK válido de la misma versión/arquitectura del OBS objetivo, obtenido del proyecto oficial o de una construcción local de esa versión.

Si el SDK exporta libobsConfig.cmake y el target OBS::libobs:

~~~powershell
cmake -S . -B build -G "Visual Studio 17 2022" -A x64 "-Dlibobs_DIR=C:/SDK-OBS/lib/cmake/libobs"
cmake --build build --config Release
ctest --test-dir build -C Release --output-on-failure
cmake --install build --config Release --prefix "$PWD/stage"
~~~

Cambia la ruta de ejemplo por la real. Si tu SDK no trae configuración CMake, puedes indicar explícitamente la carpeta que contiene obs-module.h y la import library correcta (el nombre real puede variar):

~~~powershell
cmake -S . -B build -G "Visual Studio 17 2022" -A x64 "-DOBS_INCLUDE_DIR=C:/SDK-OBS/include" "-DOBS_LIBRARY=C:/SDK-OBS/lib/obs.lib"
~~~

Los headers del SDK deben contener sus subcarpetas util y media-io y cualquier configuración generada que requieran. No mezcles headers de una versión con obs.lib de otra. La construcción solo enlaza con libobs y bibliotecas del Windows SDK: Winsock, COM, XmlLite, Shlwapi y WIC.

La salida esperada tras una construcción correcta es build/Release/cerritos-iphone-usb.dll. Esa ruta es un **resultado esperado**, no un archivo que venga incluido en esta entrega.

Para compilar solo las pruebas C++ sin SDK OBS:

~~~powershell
cmake -S . -B build-tests -G "Visual Studio 17 2022" -A x64 -DCCAM_BUILD_PLUGIN=OFF
cmake --build build-tests --config Release
ctest --test-dir build-tests -C Release --output-on-failure
~~~

## Instalar la DLL una vez compilada y probada

Cierra OBS. Con el esquema predeterminado legacy, stage/obs-plugins/64bit contiene la DLL. Para el OBS 25 observado, la ubicación de destino corresponde a:

~~~text
D:/Program Files (x86)/obs-studio/obs-plugins/64bit/cerritos-iphone-usb.dll
~~~

Comprueba la carpeta real de tu instalación antes de copiarla. No es un script Lua y no se carga desde Herramientas > Scripts. No se copian obs.dll ni DLL del SDK junto al plugin.

Para una versión de OBS que use el esquema moderno de plugins, configura **-DCCAM_INSTALL_LAYOUT=modern**, repite cmake --install hacia una carpeta stage y usa el diseño que corresponda a esa versión. El esquema moderno documentado por OBS coloca la DLL en C:/ProgramData/obs-studio/plugins/cerritos-iphone-usb/cerritos-iphone-usb.dll. En modo portátil se usa la carpeta plugins de esa instalación. La versión objetivo y su documentación mandan; el diseño legacy dejará de ser admitido por versiones futuras de OBS.

No hay recursos externos de idioma ni imágenes que instalar. No se ha copiado ni instalado ninguna DLL automáticamente.

## Usar con nuestra app

1. Conecta el iPhone por USB, desbloquéalo, acepta **Confiar** y comprueba que Apple Devices lo ve por cable.
2. Abre **Cerritos Cámara** en el iPhone y pulsa **Iniciar**. Deja la app abierta durante la captura.
3. En OBS, agrega una fuente de tipo **Cerritos iPhone USB (nativo)**.
4. Pulsa **Actualizar dispositivos USB** y elige el UDID correcto. El descubrimiento es asíncrono; la lista puede tardar un momento en actualizarse.
5. Deja activado **Recibir video del iPhone**. Revisa el estado y la imagen.
6. Para más iPhones, repite con fuentes nuevas y UDID diferentes. Para usar el mismo iPhone en otra escena, usa **Agregar existente**.

En OBS 28 o posterior el estado aparece como texto informativo. Al compilar para OBS 25–27, deja el cursor sobre el campo deshabilitado **Estado** para leer el detalle en su tooltip; **Ayuda** funciona igual.

Cada fuente recibe mientras está habilitada, aunque se oculte en una escena. Desactiva Recibir video si quieres soltar el teléfono. Al cambiar el UDID se cancela la conexión anterior. Si el iPhone se desconecta, espera la reconexión al mismo dispositivo. Quitar la fuente cierra sus hilos y sockets.

La fuente aparece porque tú la agregas desde OBS; el plugin no crea escenas, no modifica fuentes anteriores, no inicia grabaciones/transmisiones y no controla gimbal ni seguimiento.

## Diagnóstico

- **No hay entradas USB:** comprueba primero Apple Devices y el cable de datos. Este plugin ignora deliberadamente entradas Network.
- **Servicio Apple no disponible:** revisa el soporte de dispositivos y que el servicio local Apple esté iniciado. Este prototipo requiere usbmux plist v1 en loopback 27015.
- **Connect rechazado:** suele indicar que la app no escucha todavía en el puerto 2345 o que cambió/desapareció la conexión USB. Abre nuestra app, pulsa Iniciar y mantén el iPhone desbloqueado.
- **Sin ACK o cortes:** la conexión vuelve a intentarse. El cuerpo debe llegar y decodificarse dentro del plazo de la app. Reduce carga del PC y revisa USB antes de medir varios teléfonos.
- **Mismo UDID en otra fuente:** reutiliza la fuente existente. La app y el receptor solo reservan una conexión activa por iPhone.
- **Plugin no aparece:** verifica versión de OBS, arquitectura x64, ruta, SDK usado al compilar y dependencias del runtime C++ de Visual Studio. Consulta Ayuda > Archivos de registro en OBS.

## Estado de validación

Ver VALIDACION.md. Se revisó gramática C++, las API oficiales y vectores del contrato en JavaScript. **No se compiló ni enlazó el C++, no se ejecutaron sus pruebas nativas y no se validaron Apple Mobile Device, WIC ni video real en OBS.** No hay una DLL lista para instalar. El siguiente paso obligatorio es compilar localmente, cargarla en el OBS objetivo y probar un iPhone con la app.

## Fuentes primarias consultadas

- Template OBS y enlace libobs: https://github.com/obsproject/obs-plugintemplate
- API de fuentes/async video: https://docs.obsproject.com/reference-sources
- API de propiedades: https://docs.obsproject.com/reference-properties
- API/headers de la versión 25.0.8: https://github.com/obsproject/obs-studio/tree/25.0.8/libobs
- Instalación y compatibilidad de plugins: https://obsproject.com/kb/plugins-guide
- Cambio de rutas modernas: https://obsproject.com/kb/legacy-plugin-developer-info
- Protocolo usbmux y puerto Windows: https://github.com/libimobiledevice/libusbmuxd/blob/master/include/usbmuxd-proto.h
- ListDevices, ConnectionType y PortNumber: https://github.com/libimobiledevice/libusbmuxd/blob/master/src/libusbmuxd.c
- WIC: https://learn.microsoft.com/en-us/windows/win32/api/wincodec/nf-wincodec-iwicformatconverter-initialize
- XmlLite y DTD: https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ms752908(v=vs.85)
- Confianza/conexión Windows: https://support.apple.com/en-gb/108643

Licencia del código de este receptor: GPL-2.0-or-later, compatible con libobs. No se distribuye código de libusbmuxd/libplist; solo se implementa el protocolo documentado por upstream.
