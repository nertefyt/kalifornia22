"use strict";


const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");


const useSsl = String(process.env.PGSSL || "").toLowerCase() === "true";


function buildPoolConfig() {
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      ssl: useSsl ? { rejectUnauthorized: false } : false
    };
  }

  const requiredVars = ["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE"];
  const missingVars = requiredVars.filter(name => !process.env[name]);

  if (missingVars.length > 0) {
    throw new Error(
      `db.js: не заданы переменные окружения для подключения к PostgreSQL: ${missingVars.join(", ")}.\n` +
      `Проверь, что файл .env лежит рядом с server.js и реально содержит эти переменные, ` +
      `и что dotenv.config() вызывается ДО require("./db") (см. комментарий в шапке server.js).`
    );
  }

  return {
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT),
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE,
    ssl: useSsl ? { rejectUnauthorized: false } : false
  };
}

const poolConfig = buildPoolConfig();


const pool = new Pool(poolConfig);


pool.on("error", error => {
  console.error("PostgreSQL: неожиданная ошибка пула подключений:", error);
});


function query(text, params) {
  return pool.query(text, params);
}


async function getClient() {
  return pool.connect();
}


async function initSchema() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");

  await pool.query(schemaSql);
}


async function checkConnection() {
  const result = await pool.query("SELECT NOW() AS now");
  return result.rows[0].now;
}

module.exports = {
  pool,
  query,
  getClient,
  initSchema,
  checkConnection
};
