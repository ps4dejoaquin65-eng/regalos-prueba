# Mi watchlist

Página estática con películas y series pendientes. No usa IA.

- `config.js`: URL y clave publishable de Supabase. Vacío, guarda en el navegador.
- `supabase/schema.sql`: tablas y políticas RLS (cada usuario solo ve lo suyo).
- Fichas, carteles y plataformas: API de TMDB, con la clave que se pone en Ajustes. Se guarda en la cuenta del usuario, nunca en el repositorio.
- Nota de IMDb: opcional, con una clave de OMDb.

This product uses the TMDB API but is not endorsed or certified by TMDB. Los datos de plataformas proceden de JustWatch.
