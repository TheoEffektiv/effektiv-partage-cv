-- Qui est à l'origine de chaque activité : le client (repris dans le récapitulatif quotidien du consultant) ou Effektiv.
ALTER TABLE activity ADD COLUMN actor_kind text NOT NULL DEFAULT 'client';
UPDATE activity SET actor_kind = 'consultant'
  WHERE summary LIKE 'a invité %' OR summary LIKE 'a retiré l''accès %' OR summary LIKE 'a répondu sur %';
CREATE INDEX activity_client_idx ON activity (created_at) WHERE actor_kind = 'client';
