-- Routero: "Borrar todo" (reset the device to factory data) is retired (decided 2026-12-18, docs/PRD.md §5). It only ever worked
-- without sign-in; with a Routero company the client refused it. The real path is "Eliminar empresa". Per AGENTS.md rule 10 its
-- permission 'config:borrar' is deleted completely: from every profile and from the catalog. The owner template and the profile
-- validator read the catalog, so neither needs a new definition.

update public.perfiles set permisos = array_remove(permisos, 'config:borrar') where 'config:borrar' = any (permisos);
delete from routero_private.permisos_catalogo where clave = 'config:borrar';
