'use strict';

// Error con código HTTP explícito (validaciones, permisos, rutas)
class ErrorApi extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// Error de regla de negocio que lanzan las capas de datos (SQL y NoSQL).
// Las capas de datos no saben nada de HTTP: solo dicen qué pasó.
class ErrorNegocio extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const STATUS = {
  DUPLICADO: 409,
  REFERENCIADO: 409,
  NO_ENCONTRADO: 404,
  REGLA: 400,
  CREDENCIALES: 401,
};

module.exports = { ErrorApi, ErrorNegocio, STATUS };
