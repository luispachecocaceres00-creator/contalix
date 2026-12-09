-- Permite macros desconocidos y conserva la trazabilidad del alimento.
-- No elimina ni modifica los registros existentes.

BEGIN;

ALTER TABLE public.food_entries
  ALTER COLUMN calories DROP NOT NULL,
  ALTER COLUMN protein DROP NOT NULL,
  ALTER COLUMN carbohydrates DROP NOT NULL,
  ALTER COLUMN fat DROP NOT NULL;

ALTER TABLE public.food_entries
  ADD COLUMN IF NOT EXISTS food_id text,
  ADD COLUMN IF NOT EXISTS preparation_state text,
  ADD COLUMN IF NOT EXISTS variety text,
  ADD COLUMN IF NOT EXISTS source_id text,
  ADD COLUMN IF NOT EXISTS source_description text;

COMMIT;
