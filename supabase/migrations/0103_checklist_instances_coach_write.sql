-- Checklisten: Coaches dürfen mit den Terminen (Instanzen) ihres Teams arbeiten.
--
-- Bisher durften nur Personen mit Checklisten-Vorlagen (bzw. früher nur der
-- Admin) Instanzen anlegen und ändern. Für Coaches schlug deshalb fehl:
--   - das automatische Anlegen, wenn für ihr Team noch kein Termin besteht,
--   - "Abschliessen" (blieb ohne Fehlermeldung wirkungslos),
--   - das Speichern der Notiz zur Checkliste.
-- Neu dürfen Coaches mit dem Modul Checklisten Instanzen ihres Teams anlegen
-- und ändern. Löschen bleibt dem Admin vorbehalten (0091).

drop policy if exists checklist_instances_insert on checklist_instances;
create policy checklist_instances_insert on checklist_instances for insert
  with check (
    has_module('checklisten_verwaltung')
    or (
      team_id in (select module_team_ids('checklisten'))
      and checklist_id in (select id from checklists)
    )
  );

drop policy if exists checklist_instances_update on checklist_instances;
create policy checklist_instances_update on checklist_instances for update
  using (
    has_module('checklisten_verwaltung')
    or team_id in (select module_team_ids('checklisten'))
  )
  with check (
    has_module('checklisten_verwaltung')
    or team_id in (select module_team_ids('checklisten'))
  );
