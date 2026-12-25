# Welcome to your Lovable project

TODO: Document your project here

## Pipeline map rule (25 Dec 2026)

The admin page `/admin/pipeline-map` is the owner's picture of how an order really moves.
Any change to how leads, quotations or orders move must update it in the same change:

- Add or change the stage / arrow in `src/lib/pipelineRoutes.ts` (`NODES`, `ROUTES`).
- Give a switchable arrow a row in `pipeline_routes` (new migration) and check it with
  `public.pipeline_route_on('<key>')` inside the database function that does the move,
  and with `usePipelineRoutes().isOn('<key>')` on the button that starts it.
- `src/lib/pipelineRoutes.test.ts` fails if an arrow has no database row, and the map page
  warns (via `pipeline_map_audit()`) if a function uses a switch the map does not draw.
