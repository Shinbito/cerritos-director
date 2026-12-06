// Fixture exclusiva de pruebas: evita crear credenciales en el perfil del operador.
process.env.CERRITOS_CONTROL_TOKEN||='a'.repeat(64);
