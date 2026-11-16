# Routero — esquema SQL v1 (multiempresa)

- `20261114_routero_v1.sql`: migración diseñada por ChatGPT (página "Routero — Esquema SQL v1" en Notion).
- `pruebas_chatgpt.sql`: pruebas de ChatGPT (aislamiento, FK cruzada, chofer, reintento, versión vieja, revocación, anónimo, Realtime).
- `pruebas_claude.sql`: 17 pruebas adicionales de Claude (roles despacho/vendedor/chofer, campos no permitidos, entidades sin RPC, sin sesión, revocado).
- `boot.sql`: simula Supabase Auth en PostgreSQL local.

Verificado por Claude el 14 nov 2026 en PostgreSQL 16 local: las dos baterías pasan.
NO está aplicado en el Supabase del piloto. Va en un proyecto Supabase de pruebas aparte.
