# Validación — receptor nativo Windows 0.1.0

Fecha: 1 de noviembre de 2026.

## Ejecutado en este entorno

- 14 comprobaciones de referencia JavaScript del contrato CCAM v1: vectores válidos compartidos con iOS, límites, magic, versión, flags, cabecera incompleta, ACK, secuencias y reconstrucción en todos los cortes de un paquete TCP de ejemplo. Ejecutadas dentro de Node, sin procesos externos.
- Revisión de gramática de 8 archivos C++/headers mediante tree-sitter-cpp en WebAssembly. Sin nodos ERROR ni missing. Para plugin.cpp se quitaron únicamente las invocaciones de OBS_DECLARE_MODULE y MODULE_EXPORT al analizarlo, porque su expansión viene de headers de OBS. Esto **no equivale a preprocesar, compilar ni enlazar**.
- CMakePresets.json y fixtures JSON analizados correctamente.
- API de OBS revisada contra documentación oficial y headers del tag 25.0.8. Se comprobó que OBS_TEXT_INFO no existe en SDK 25–27; el código usa tooltip en esas versiones. El camino de video/propiedades utilizado está declarado en los headers 25.0.8.
- Protocolo usbmux revisado contra el upstream de libusbmuxd: loopback Windows 27015, cabecera LE de 16 bytes, plist v1 MESSAGE_PLIST=8, ListDevices, filtro USB, DeviceID y PortNumber=htons(2345), que en Windows vale 10505 en el entero plist.
- Cliente de transporte con operaciones no bloqueantes y sondeo cancelable de hasta 100 ms. Lectura exacta de fragmentos, límites antes de reservar, máximo 1 MiB para control XML y 8 MiB para JPEG. WIC comprueba dimensiones antes de reservar BGRA.
- La DTD estándar de Apple se elimina como cadena conocida antes de XmlLite; cualquier otra DTD se rechaza. No se carga un DTD por red ni se procesan entidades externas.
- Se contrastó el contrato con ../protocol/CCAM-v1.md y sus fixtures. JPEG 1..8 MiB se acepta en la cabecera; WIC rechaza cualquier cuerpo que no sea un JPEG válido. El ACK confirma entrega a OBS y no una medida de latencia física.

Herramientas de revisión de gramática descargadas de npm y verificadas por integridad SHA-512: web-tree-sitter 0.20.8 y tree-sitter-wasms 0.1.13. Son privadas de la validación y no son dependencias del plugin.

## Pruebas C++ incluidas, pendientes de ejecutar

- tests/ccam_tests.cpp: 14 comprobaciones del parser y ACK reales usados por el receptor.
- tests/usbmux_tests.cpp: 13 comprobaciones del parser plist real, USB vs Network, UDID repetido/normalización, entradas inválidas, límites y puerto en orden de red.

Se compilan y ejecutan con los comandos de LEEME.md. Las pruebas de protocolo pueden compilarse sin SDK OBS, usando CCAM_BUILD_PLUGIN=OFF, pero sí requieren el compilador y Windows SDK.

## No validado todavía

**No se lanzó compilador ni otro proceso, no existe DLL, no se cargó el módulo en OBS y no se probaron los tests C++ nativos.** El entorno bloquea el lanzamiento de procesos. La revisión gramatical no detecta errores de tipos, enlaces, ABI o comportamiento nativo.

Tampoco se validaron contra hardware: Apple Mobile Device/Apple Devices, confianza del iPhone, conexión a la app iOS, decodificación WIC, imagen en OBS, reconexión física, consumo de CPU o varias cámaras. El OBS observado por el agente principal es 25.0.8 x64; hay que compilar con el SDK objetivo y probarlo allí.

No se usó GPU ni se modificó D:/futbol-bot ni otra aplicación. No se instaló nada en OBS. No se incluyen modelos, videos, drivers ni binarios de terceros.

## Repetir comprobación de referencia JavaScript

~~~text
node tests/contract_tests.mjs
~~~

Estas 14 pruebas verifican una implementación de referencia en JavaScript y los vectores. No ejecutan C++/usbmux/WIC.
