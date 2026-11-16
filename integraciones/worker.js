"use strict";

const { Client } = require("pg");
const { OAuth2Client } = require("google-auth-library");

function googleClient(env) {
  const oauth = new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: env.GOOGLE_REFRESH_TOKEN });

  return async function google(url, options = {}) {
    const target = new URL(url);
    if (target.protocol !== "https:" || !["www.googleapis.com", "sheets.googleapis.com"].includes(target.hostname)) {
      throw new Error("Destino de Google no permitido");
    }
    const { allowStatuses = [], ...request } = options;
    const headers = new Headers(request.headers);
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { token } = await oauth.getAccessToken();
      if (!token) throw new Error("Google no devolvió un token de acceso");
      headers.set("authorization", "Bearer " + token);
      response = await fetch(target, {
        ...request, headers, redirect: "error", signal: AbortSignal.timeout(30000)
      });
      if (response.status !== 401 || attempt) break;
      await response.body?.cancel();
      oauth.setCredentials({ refresh_token: env.GOOGLE_REFRESH_TOKEN });
    }
    if (!response.ok && !allowStatuses.includes(response.status)) {
      await response.body?.cancel();
      throw new Error("Google respondió HTTP " + response.status);
    }
    return response;
  };
}

async function main(env = process.env) {
  process.env.TZ = "America/New_York";
  const workers = [];
  if (env.LP_ENABLE_SHEETS === "1") workers.push(["Sheets", require("./sheets").runSheets]);
  if (env.LP_ENABLE_SHEETS === "1" && !env.GOOGLE_SHEET_ID) throw new Error("Falta la variable GOOGLE_SHEET_ID");
  if (env.LP_ENABLE_DRIVE === "1") workers.push(["Drive", require("./drive").runDrive]);
  if (env.LP_ENABLE_SHEETS === "1" && !env.GOOGLE_SHEET_ID) throw new Error("Falta la variable GOOGLE_SHEET_ID");
  if (env.LP_ENABLE_DRIVE === "1" && !env.GOOGLE_DRIVE_FOLDER_ID) throw new Error("Falta la variable GOOGLE_DRIVE_FOLDER_ID");
  if (!workers.length) throw new Error("Habilite Sheets o Drive para ejecutar el proceso");
  for (const name of ["DATABASE_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"]) {
    if (!env[name]) throw new Error("Falta la variable " + name);
  }
  const db = new Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 10000,
    query_timeout: 45000,
    statement_timeout: 40000,
    keepAlive: true
  });
  db.on("error", () => console.error("Se perdió la conexión con PostgreSQL"));
  await db.connect();
  try {
    const { rows } = await db.query("select pg_try_advisory_lock(82451072) as acquired");
    if (!rows[0].acquired) return;
    const google = googleClient(env);
    for (const [name, run] of workers) {
      try {
        await run({ db, google, env });
        console.log(name + " terminó el ciclo");
      } catch (error) {
        const safeCode = error.code || error.response?.status;
        console.error(name + " dejó trabajo pendiente" + (safeCode ? " (" + safeCode + ")" : ""));
        process.exitCode = 1;
      }
    }
  } finally {
    await db.end();
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.message.startsWith("Falta la variable ") || error.message.startsWith("Habilite ")
    ? error.message : "El proceso de Google no pudo iniciarse. Revise la conexión y la configuración del servidor.");
  process.exitCode = 1;
});
module.exports = { googleClient };


