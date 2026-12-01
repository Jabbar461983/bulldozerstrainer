import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input, Label } from '../../components/Input';
import { fetchTeamOptions } from '../../lib/teams';
import type { TeamOption } from '../../lib/teams';
import {
  fetchChecklistInstances,
  fetchArchivedChecklistInstances,
  deleteChecklistInstance,
  createChecklistInstance,
} from './api';
import type { ChecklistRow, ChecklistInstanceRow } from './api';

function formatDate(dateIso: string): string {
  return new Date(`${dateIso}T00:00:00`).toLocaleDateString('de-CH', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

interface ChecklistInstancesManagerDialogProps {
  checklist: ChecklistRow;
  onClose: () => void;
}

export function ChecklistInstancesManagerDialog({ checklist, onClose }: ChecklistInstancesManagerDialogProps) {
  const [instances, setInstances] = useState<ChecklistInstanceRow[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Termin zuweisen: Datum + Team(s) (+ optional Anlass) -> je Team eine Instanz
  const [teamOptions, setTeamOptions] = useState<TeamOption[]>([]);
  const [newDate, setNewDate] = useState('');
  const [newTeamIds, setNewTeamIds] = useState<Set<string>>(new Set());
  const [newContext, setNewContext] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetchTeamOptions()
      .then((options) => {
        // Nur Teams, denen die Checkliste zugewiesen ist (sonst sehen die Coaches sie nicht).
        const allowed = checklist.is_global ? options : options.filter((o) => checklist.teamIds.includes(o.teamId));
        setTeamOptions(allowed.sort((a, b) => `${a.categoryName}${a.teamName}`.localeCompare(`${b.categoryName}${b.teamName}`, 'de-CH')));
      })
      .catch(() => setTeamOptions([]));
  }, [checklist]);

  function toggleNewTeam(id: string) {
    setNewTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleAssign() {
    if (!newDate || newTeamIds.size === 0) return;
    setAssigning(true);
    setError(null);
    setNotice(null);
    try {
      const existing = new Set((instances ?? []).map((i) => `${i.team_id}|${i.event_date}`));
      let created = 0;
      let skipped = 0;
      for (const teamId of newTeamIds) {
        if (existing.has(`${teamId}|${newDate}`)) {
          skipped++;
          continue;
        }
        await createChecklistInstance({
          checklist_id: checklist.id,
          team_id: teamId,
          event_date: newDate,
          event_context: newContext.trim() || null,
        });
        created++;
      }
      setNotice(
        `${created} Termin(e) zugewiesen.` +
          (skipped > 0 ? ` ${skipped} übersprungen, weil am ${formatDate(newDate)} für dieses Team schon vorhanden.` : ''),
      );
      setNewTeamIds(new Set());
      setNewContext('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Termin konnte nicht zugewiesen werden.');
    } finally {
      setAssigning(false);
    }
  }

  async function load() {
    setError(null);
    try {
      const [active, archived] = await Promise.all([
        fetchChecklistInstances(checklist.id),
        fetchArchivedChecklistInstances(checklist.id),
      ]);
      const all = [...active, ...archived].sort((a, b) =>
        (b.event_date ?? b.created_at).localeCompare(a.event_date ?? a.created_at),
      );
      setInstances(all);
      setSelectedIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Instanzen konnten nicht geladen werden.');
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checklist.id]);

  const deletableIds = (instances ?? []).filter((i) => !i.archived_at).map((i) => i.id);
  const allDeletableSelected = deletableIds.length > 0 && deletableIds.every((id) => selectedIds.has(id));

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds(allDeletableSelected ? new Set() : new Set(deletableIds));
  }

  async function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    if (!confirm(`${selectedIds.size} Instanz(en) wirklich unwiderruflich löschen?`)) return;
    setDeleting(true);
    setError(null);
    try {
      for (const id of selectedIds) {
        await deleteChecklistInstance(id);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteSingle(id: string) {
    if (!confirm('Diese Instanz wirklich unwiderruflich löschen?')) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteChecklistInstance(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal
      title={`Termine: ${checklist.title}`}
      onClose={onClose}
      wide
      footer={
        <Button variant="secondary" onClick={onClose}>
          Schliessen
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-3 rounded-md border border-border bg-surface-alt p-3">
          <p className="text-sm font-semibold text-text">Termin zuweisen</p>
          {teamOptions.length === 0 ? (
            <p className="text-sm text-text-muted">
              Dieser Checkliste ist noch kein Team zugewiesen. Bitte zuerst unter „Bearbeiten“ Teams auswählen.
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="assign-date">Datum</Label>
                  <Input id="assign-date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="assign-context">Anlass (optional)</Label>
                  <Input
                    id="assign-context"
                    placeholder="z.B. Heimspiel gegen …"
                    value={newContext}
                    onChange={(e) => setNewContext(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label>Team(s)</Label>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {teamOptions.map((t) => (
                    <label key={t.teamId} className="flex items-center gap-2 text-sm text-text">
                      <input
                        type="checkbox"
                        className="size-5"
                        checked={newTeamIds.has(t.teamId)}
                        onChange={() => toggleNewTeam(t.teamId)}
                      />
                      {t.categoryName} · {t.teamName}
                    </label>
                  ))}
                </div>
              </div>
              <Button
                className="self-start"
                disabled={!newDate || newTeamIds.size === 0 || assigning}
                onClick={() => void handleAssign()}
              >
                {assigning ? 'Weist zu…' : 'Termin zuweisen'}
              </Button>
            </>
          )}
          {notice && <p className="text-sm text-success">{notice}</p>}
        </div>

        {error && <div className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{error}</div>}

        {instances === null ? (
          <p className="text-sm text-text-muted">Lädt…</p>
        ) : instances.length === 0 ? (
          <p className="text-sm text-text-muted">Noch keine Termine vorhanden.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allDeletableSelected}
                  onChange={toggleSelectAll}
                  disabled={deletableIds.length === 0}
                  className="rounded border-border"
                />
                Alle offenen auswählen
              </label>
              <Button
                variant="secondary"
                className="text-danger"
                disabled={selectedIds.size === 0 || deleting}
                onClick={() => void handleDeleteSelected()}
              >
                {deleting ? 'Löscht…' : `Ausgewählte löschen (${selectedIds.size})`}
              </Button>
            </div>

            <div className="max-h-[60vh] space-y-2 overflow-y-auto">
              {instances.map((instance) => {
                const isArchived = !!instance.archived_at;
                return (
                  <Card key={instance.id} className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(instance.id)}
                      onChange={() => toggleSelected(instance.id)}
                      disabled={isArchived}
                      className="rounded border-border"
                      title={isArchived ? 'Abgeschlossene Checklisten können nicht gelöscht werden.' : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-text">
                        {instance.event_date ? formatDate(instance.event_date) : 'Kein Datum'}
                        {instance.teamName ? ` · ${instance.teamName}` : ''}
                      </p>
                      {instance.event_context && <p className="text-xs text-text-muted">{instance.event_context}</p>}
                      <p className="text-xs text-text-muted">
                        Fortschritt: {instance.progress.completed} / {instance.progress.total}
                      </p>
                    </div>
                    <span
                      className={`rounded px-2.5 py-1 text-xs font-medium ${
                        isArchived ? 'bg-success/10 text-success' : 'bg-accent/10 text-accent'
                      }`}
                    >
                      {isArchived ? 'Abgeschlossen' : 'Offen'}
                    </span>
                    <Button
                      variant="secondary"
                      className="text-danger"
                      disabled={isArchived || deleting}
                      title={isArchived ? 'Abgeschlossene Checklisten können nicht gelöscht werden.' : undefined}
                      onClick={() => void handleDeleteSingle(instance.id)}
                    >
                      Löschen
                    </Button>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
