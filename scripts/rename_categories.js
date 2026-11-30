/**
 * Script de migración: Renombrar categorías de habitaciones
 * Royal Master Suite        → Habitación Presidencial
 * Executive Corner Suite    → Habitación Ejecutiva
 * Deluxe Family Suite       → Habitación Familiar
 * Premium King Room         → Habitación King Premium
 * Deluxe Room               → Habitación Deluxe
 * + ajustes de nombres de filas individuales
 */
const { pool } = require('../db/pool');

(async () => {
  const updates = [
    ["UPDATE habitaciones SET categoria = ? WHERE categoria = ?", ['Habitacion Presidencial', 'Royal Master Suite']],
    ["UPDATE habitaciones SET categoria = ? WHERE categoria = ?", ['Habitacion Ejecutiva', 'Executive Corner Suite']],
    ["UPDATE habitaciones SET categoria = ? WHERE categoria = ?", ['Habitacion Familiar', 'Deluxe Family Suite']],
    ["UPDATE habitaciones SET categoria = ? WHERE categoria = ?", ['Habitacion King Premium', 'Premium King Room']],
    ["UPDATE habitaciones SET categoria = ? WHERE categoria = ?", ['Habitacion Deluxe', 'Deluxe Room']],
    // nombres de filas individuales
    ["UPDATE habitaciones SET nombre = ? WHERE id = ?", ['Habitacion Embajador', 'STE-404']],
    ["UPDATE habitaciones SET nombre = ? WHERE id = ?", ['Habitacion Ejecutiva', 'STE-410']],
    ["UPDATE habitaciones SET nombre = ? WHERE id = ?", ['Habitacion Jardin Planta Baja', 'STE-101']],
    ["UPDATE habitaciones SET descripcion = ? WHERE id = ?", ['Habitacion de amplio metraje con terraza privada en tercer piso.', 'STE-304']],
    ["UPDATE habitaciones SET descripcion = ? WHERE id = ?", ['Habitacion ejecutiva equipada con sala de trabajo privada y terraza.', 'STE-410']],
    ["UPDATE habitaciones SET descripcion = ? WHERE id = ?", ['Habitacion con acceso directo al parque y cerradura electronica RFID.', 'STE-101']],
  ];

  for (const [sql, params] of updates) {
    const [r] = await pool.query(sql, params);
    console.log(`OK (${r.affectedRows} rows) — ${sql.substring(0, 55)}`);
  }

  const [rows] = await pool.query('SELECT id, numero, nombre, categoria FROM habitaciones ORDER BY CAST(numero AS UNSIGNED) DESC');
  console.table(rows);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

