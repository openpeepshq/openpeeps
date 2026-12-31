-- 0034_rename_legacy_theme_base
--
-- Communities from before the rename to OpenPeeps still store an old theme
-- name. The code only knows the new names, so the theme settings page selected
-- neither option and a community that chose dark was served light.
--
-- Idempotent: only the two old names match.
--
-- References #2407

UPDATE configs
SET body = jsonb_set(
  body,
  '{config,theme,base}',
  CASE body #>> '{config,theme,base}'
    WHEN 'AllPeepDark' THEN '"OpenpeepsDark"'::jsonb
    ELSE '"OpenpeepsLight"'::jsonb
  END
)
WHERE key = 'openpeeps-community'
  AND body #>> '{config,theme,base}' IN ('AllPeepDark', 'AllPeepLight');
