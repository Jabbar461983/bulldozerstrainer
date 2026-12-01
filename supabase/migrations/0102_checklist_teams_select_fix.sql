-- Checklisten: Coaches sahen Team-Checklisten nicht.
--
-- Seit 0096 durfte checklist_teams (welche Checkliste welchem Team
-- zugewiesen ist) nur mit dem Modul Checklisten-Vorlagen gelesen werden.
-- Die Sichtbarkeit einer Checkliste (checklists_select) prüft aber genau
-- diese Zuweisung - für Coaches war sie deshalb immer leer, sichtbar waren
-- nur globale Checklisten. Neu darf jeder die Zuweisungen seiner Teams mit
-- dem Modul Checklisten lesen. Schreiben bleibt unverändert.

drop policy if exists checklist_teams_select on checklist_teams;
create policy checklist_teams_select on checklist_teams for select
  using (
    has_module('checklisten_verwaltung')
    or team_id in (select module_team_ids('checklisten'))
  );
