/* Modo Routero (inicio de sesión con usuarios de Supabase). Proyecto de PRUEBAS "routero-pruebas".
   La clave publishable es pública por diseño (va en el cliente); nunca poner aquí service_role.
   Sin url o sin clave el modo queda apagado y la app funciona como siempre (sin inicio de sesión).
   Si la sincronización del piloto (LP_SUPABASE) está activa, este modo tampoco se enciende. */
window.ROUTERO = window.ROUTERO === undefined ? {
  url: "https://fixeyuiplrixbinauwlg.supabase.co",
  publishableKey: "sb_publishable_vL4KkOAM7xsUJTQt7Z_JLA_nKoOGi4D"
} : window.ROUTERO;
