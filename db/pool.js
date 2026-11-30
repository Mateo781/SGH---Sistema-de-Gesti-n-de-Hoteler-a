/**
 * SGH - Conexión a Base de Datos MySQL (sgh_620)
 * Lee configuración desde variables de entorno o archivo .env opcional.
 */

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const DB_CONFIG = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
  database: process.env.DB_NAME || 'sgh_620',
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true
};

const pool = mysql.createPool(DB_CONFIG);

/**
 * Garantiza que existan las tablas/columnas complementarias para Bitácora de Limpieza
 * y Auditorías de Suites incluso si se importó una versión previa de sgh_620.sql.
 */
async function ensureSchema() {
  const conn = await pool.getConnection();
  try {
    const [cols] = await conn.query(
      "SHOW COLUMNS FROM habitaciones LIKE 'limpieza_estado'"
    );
    if (cols.length === 0) {
      await conn.query(`
        ALTER TABLE habitaciones
          ADD COLUMN piso TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER numero,
          ADD COLUMN limpieza_estado ENUM('PENDIENTE', 'EN_LIMPIEZA', 'LIMPIA', 'NO_MOLESTAR') NOT NULL DEFAULT 'LIMPIA' AFTER estado,
          ADD COLUMN limpieza_prioridad ENUM('URGENTE', 'ALTA', 'NORMAL') NOT NULL DEFAULT 'NORMAL' AFTER limpieza_estado,
          ADD COLUMN limpieza_ocupacion VARCHAR(80) NOT NULL DEFAULT 'Disponible' AFTER limpieza_prioridad,
          ADD COLUMN limpieza_nota VARCHAR(255) NULL AFTER limpieza_ocupacion
      `);
      await conn.query(`
        UPDATE habitaciones
        SET piso = GREATEST(1, FLOOR(CAST(numero AS UNSIGNED) / 100))
      `);
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS limpieza_bitacora (
        id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        habitacion_id      VARCHAR(20)     NULL,
        ubicacion          VARCHAR(80)     NOT NULL,
        evento             VARCHAR(160)    NOT NULL,
        detalle            TEXT            NULL,
        responsable_id     VARCHAR(20)     NULL,
        responsable_nombre VARCHAR(120)    NOT NULL,
        fecha_evento       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_limpieza_bitacora_hab (habitacion_id),
        CONSTRAINT fk_limpieza_hab
          FOREIGN KEY (habitacion_id) REFERENCES habitaciones (id)
          ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT fk_limpieza_resp
          FOREIGN KEY (responsable_id) REFERENCES usuarios (id)
          ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS auditorias_suites (
        id              BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
        habitacion_id   VARCHAR(20)      NOT NULL,
        estado          ENUM('APROBADA', 'PENDIENTE', 'OBSERVADA', 'BLOQUEADA') NOT NULL DEFAULT 'PENDIENTE',
        puntaje         TINYINT UNSIGNED NOT NULL DEFAULT 100,
        precio_noche    DECIMAL(10,2)    NOT NULL,
        checklist_json  TEXT             NOT NULL,
        auditor_id      VARCHAR(20)      NULL,
        auditor_nombre  VARCHAR(120)     NOT NULL,
        notas           TEXT             NULL,
        fecha_auditoria DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_auditoria_suite_hab (habitacion_id),
        CONSTRAINT fk_auditoria_suite_hab
          FOREIGN KEY (habitacion_id) REFERENCES habitaciones (id)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_auditoria_suite_user
          FOREIGN KEY (auditor_id) REFERENCES usuarios (id)
          ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB
    `);

    const roomImageUpdates = [
      ['STE-302', 'img/suite_terraza_jardin.jpg', 'img/suite_embajador.jpg'],
      ['STE-205', 'img/suite_lago_superior.jpg', 'img/suite_penthouse.jpg'],
      ['STE-410', 'img/suite_ejecutiva_410.jpg', 'img/suite_embajador.jpg'],
      ['STE-314', 'img/suite_deluxe_314.jpg', 'img/suite_penthouse.jpg'],
      ['STE-304', 'img/suite_gran_terraza_304.jpg', 'img/suite_embajador.jpg'],
      ['STE-101', 'img/suite_jardin_pb_101.jpg', 'img/suite_penthouse.jpg']
    ];
    for (const [id, nextUrl, legacyUrl] of roomImageUpdates) {
      await conn.query(
        'UPDATE habitaciones SET imagen_url = ? WHERE id = ? AND imagen_url = ?',
        [nextUrl, id, legacyUrl]
      );
    }
  } finally {
    conn.release();
  }
}

module.exports = {
  pool,
  DB_CONFIG,
  ensureSchema
};
