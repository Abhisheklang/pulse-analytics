"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, LayoutGrid, List, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button, CustomSelect, DateRangePicker, Dialog, presetRange } from "@pulse/ui";
import { api, Board, BoardLayout, Team } from "@/lib/api";
import { BoardEditor, BoardGrid, EntityOption, loadEntities } from "@/components/Boards";
import { ShareButton, ShareManager } from "@/components/Shares";

const BOARD_TYPE_OPTIONS = [
  { value: "mixed", label: "Mixed" },
  { value: "website", label: "Website" },
  { value: "link", label: "Link" },
  { value: "pixel", label: "Pixel" },
  { value: "dashboard", label: "Dashboard" },
];

export function BoardsListPage() {
  const router = useRouter();
  const [boards, setBoards] = useState<Board[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name");
  const [view, setView] = useState("cards");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState("mixed");
  const [teamId, setTeamId] = useState("personal");
  const [cloneOf, setCloneOf] = useState<Board | null>(null);
  const [cloneName, setCloneName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Board | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, teamList] = await Promise.all([
        api<Board[]>("/api/boards"),
        api<Team[]>("/api/teams"),
      ]);
      setBoards(list); setTeams(teamList); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load boards"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const filtered = boards.filter((board) =>
      `${board.name} ${board.description || ""}`.toLowerCase().includes(search.toLowerCase()));
    return [...filtered].sort((a, b) => sort === "created"
      ? b.createdAt.localeCompare(a.createdAt) : a.name.localeCompare(b.name));
  }, [boards, search, sort]);

  const create = async () => {
    setError("");
    try {
      const board = await api<Board>("/api/boards", {
        method: "POST",
        body: JSON.stringify({
          name, description, type,
          parameters: { rows: [{ id: "r1", columns: [{ id: "c1", width: 12, widget: null }] }] },
          ...(teamId !== "personal" ? { teamId } : {}),
        }),
      });
      router.push(`/boards/${board.id}/design`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create the board"));
    }
  };

  const clone = async () => {
    if (!cloneOf) return;
    setError("");
    try {
      const copy = await api<Board>(`/api/boards/${cloneOf.id}/clone`, {
        method: "POST", body: JSON.stringify({ name: cloneName || `${cloneOf.name} copy` }),
      });
      setCloneOf(null);
      router.push(`/boards/${copy.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not clone the board"));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/boards/${confirmDelete.id}`, { method: "DELETE" });
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the board"));
    }
  };

  const ownerName = (board: Board) => board.teamId
    ? teams.find((t) => t.id === board.teamId)?.name || "Team" : "Personal";
  const widgetCount = (board: Board) =>
    (board.parameters?.rows || []).reduce(
      (sum, row) => sum + row.columns.filter((c) => c.widget).length, 0);

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Boards")} </h1>
          <p> {pulseT("Saved widget layouts over your websites, links and pixels.")} </p>
        </div>
        <Button variant="primary" onClick={() => setAddOpen(true)}><Plus size={16} />  {pulseT("Add board")} </Button>
      </div>

      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} placeholder={pulseT("Search boards")}
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label={pulseT("Search boards")} />
        </div>
        <CustomSelect label={pulseT("Sort boards")} value={sort} onChange={setSort} options={[
          { value: "name", label: pulseT("Sort by name") },
          { value: "created", label: pulseT("Sort by newest") },
        ]} />
        <Button variant={view === "cards" ? "outline" : "quiet"} size="sm" onClick={() => setView("cards")} aria-label={pulseT("Card view")}>
          <LayoutGrid size={16} />
        </Button>
        <Button variant={view === "table" ? "outline" : "quiet"} size="sm" onClick={() => setView("table")} aria-label={pulseT("Table view")}>
          <List size={16} />
        </Button>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {loading ? <div className="card empty"> {pulseT("Loading boards")} </div>
        : !visible.length ? (
          <div className="card empty">
            {search ? <p> {pulseT("No boards match your search.")} </p> : (<>
              <p> {pulseT("No boards yet.")} </p>
              <Button variant="primary" onClick={() => setAddOpen(true)}><Plus size={16} />  {pulseT("Add your first board")} </Button>
            </>)}
          </div>
        ) : view === "cards" ? (
          <div className="grid-2">
            {visible.map((board) => (
              <div key={board.id} className="card site-card">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                  <Link prefetch={false} href={`/boards/${board.id}`} style={{ minWidth: 0 }}>
                    <strong style={{ display: "block" }}>{board.name}</strong>
                    <span className="muted small">
                      {BOARD_TYPE_OPTIONS.find((t) => t.value === board.type)?.label || board.type}
                      {" · "}{ownerName(board)} · {widgetCount(board)}  {pulseT("widgets")}
</span>
                    {board.description && <span className="muted small" style={{ display: "block", marginTop: 6 }}>{pulseT(board.description)}</span>}
                  </Link>
                  <span style={{ display: "flex", gap: 4, height: "fit-content" }}>
                    <Link prefetch={false} className="btn quiet sm" href={`/boards/${board.id}/design`} aria-label={`Design ${board.name}`}>
                      <Pencil size={14} />
                    </Link>
                    <Button variant="quiet" size="sm" aria-label={`Clone ${board.name}`}
                      onClick={() => { setCloneOf(board); setCloneName(`${board.name} copy`); }}>
                      <Copy size={14} />
                    </Button>
                    <Button variant="quiet" size="sm" aria-label={`Delete ${board.name}`}
                      onClick={() => setConfirmDelete(board)}>
                      <Trash2 size={14} />
                    </Button>
                  </span>
                </div>
                <p className="muted small" style={{ marginBottom: 0 }}>
                   {pulseT("Created")} {new Date(board.createdAt).toLocaleDateString(getStoredLocale())}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="card table-wrap">
            <table className="data-table">
              <thead><tr><th> {pulseT("Name")} </th><th> {pulseT("Type")} </th><th> {pulseT("Owner")} </th><th className="num"> {pulseT("Widgets")} </th><th> {pulseT("Created")} </th><th /></tr></thead>
              <tbody>
                {visible.map((board) => (
                  <tr key={board.id}>
                    <td><Link prefetch={false} href={`/boards/${board.id}`}><strong>{board.name}</strong></Link></td>
                    <td className="muted">{pulseT(BOARD_TYPE_OPTIONS.find((t) => t.value === board.type)?.label || board.type)}</td>
                    <td className="muted">{ownerName(board)}</td>
                    <td className="num">{widgetCount(board)}</td>
                    <td className="muted">{new Date(board.createdAt).toLocaleDateString(getStoredLocale())}</td>
                    <td>
                      <Link prefetch={false} className="btn quiet sm" href={`/boards/${board.id}/design`} aria-label={`Design ${board.name}`}>
                        <Pencil size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {addOpen && (
        <Dialog title={pulseT("Add board")} onClose={() => setAddOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="board-name"> {pulseT("Name")} </label>
            <input id="board-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="board-description"> {pulseT("Description")} </label>
            <input id="board-description" className="input" value={description}
              onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
            <div className="field">
              <span className="field-label"> {pulseT("Board type")} </span>
              <CustomSelect label={pulseT("Board type")} value={type} onChange={setType} options={pulseOptions(BOARD_TYPE_OPTIONS)} />
            </div>
            {teams.length > 0 && (
              <div className="field">
                <span className="field-label"> {pulseT("Owner")} </span>
                <CustomSelect label={pulseT("Owner")} value={teamId} onChange={setTeamId} options={[
                  { value: "personal", label: pulseT("Personal") },
                  ...teams.map((team) => ({ value: team.id, label: team.name })),
                ]} />
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setAddOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={create}> {pulseT("Create and design")} </Button>
          </div>
        </Dialog>
      )}

      {cloneOf && (
        <Dialog title={pulseT("Clone board")} description={`A copy of ${cloneOf.name}, owned by you.`}
          onClose={() => setCloneOf(null)}>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="clone-name"> {pulseT("Name")} </label>
            <input id="clone-name" className="input" value={cloneName}
              onChange={(e) => setCloneName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setCloneOf(null)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={clone}> {pulseT("Clone board")} </Button>
          </div>
        </Dialog>
      )}

      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The board and its share links will stop working.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Cancel")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete board")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function BoardViewPage({ boardId }: { boardId: string }) {
  const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null);
  const [range, setRange] = useState(() => presetRange("30d"));
  const [error, setError] = useState("");
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneName, setCloneName] = useState("");

  useEffect(() => {
    api<Board>(`/api/boards/${boardId}`).then(setBoard)
      .catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load this board")));
  }, [boardId]);

  const clone = async () => {
    try {
      const copy = await api<Board>(`/api/boards/${boardId}/clone`, {
        method: "POST", body: JSON.stringify({ name: cloneName }),
      });
      router.push(`/boards/${copy.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not clone the board"));
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{board ? board.name : pulseT("Board")}</h1>
          <p>{board?.description || (board ? pulseT("{0} board", [pulseT(BOARD_TYPE_OPTIONS.find((t) => t.value === board.type)?.label || board.type)]) : "")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <DateRangePicker value={range} onChange={setRange} />
          {board && <ShareButton endpoint={`/api/boards/${boardId}`} entityName={board.name} />}
          <Button variant="outline" onClick={() => { setCloneName(board ? `${board.name} copy` : ""); setCloneOpen(true); }}>
            <Copy size={16} />  {pulseT("Clone")}
</Button>
          <Link prefetch={false} className="btn outline" href={`/boards/${boardId}/edit`}>
            <Pencil size={16} />  {pulseT("Edit")}
</Link>
          <Link prefetch={false} className="btn primary" href={`/boards/${boardId}/design`}> {pulseT("Design")} </Link>
        </div>
      </div>
      {error && <div className="card empty"><p className="error-text">{error}</p></div>}
      {board
        ? <BoardGrid layout={board.parameters} range={range} />
        : !error && <div className="card empty"> {pulseT("Loading board")} </div>}
      {cloneOpen && (
        <Dialog title={pulseT("Clone board")} onClose={() => setCloneOpen(false)}>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="clone-name"> {pulseT("Name")} </label>
            <input id="clone-name" className="input" value={cloneName}
              onChange={(e) => setCloneName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setCloneOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={clone}> {pulseT("Clone board")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function BoardEditorPage({ boardId, mode }: { boardId: string; mode: "design" | "edit" }) {
  const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null);
  const [layout, setLayout] = useState<BoardLayout>({ rows: [] });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState("mixed");
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [range, setRange] = useState(() => presetRange("30d"));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = board ? JSON.stringify(layout) !== JSON.stringify(board.parameters)
    || name !== board.name || description !== (board.description || "") || type !== board.type : false;

  useEffect(() => {
    api<Board>(`/api/boards/${boardId}`).then((row) => {
      setBoard(row); setLayout(row.parameters); setName(row.name);
      setDescription(row.description || ""); setType(row.type);
    }).catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load this board")));
    loadEntities().then(setEntities).catch((err) => setError(
      pulseT("Websites, links and pixels for widgets could not be loaded: {0}", [err instanceof Error ? err.message : "the server did not answer"])));
  }, [boardId]);

  const save = async () => {
    setSaving(true); setError("");
    try {
      const updated = await api<Board>(`/api/boards/${boardId}`, {
        method: "POST",
        body: JSON.stringify({ name, description, type, parameters: layout }),
      });
      setBoard(updated);
      router.push(`/boards/${boardId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the board"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{mode === "design" ? pulseT("Design board") : pulseT("Edit board")}</h1>
          <p>{board?.name}{dirty ? pulseT(" · Unsaved changes") : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <DateRangePicker value={range} onChange={setRange} />
          <Button variant="outline" onClick={() => router.push(`/boards/${boardId}`)}> {pulseT("Cancel")} </Button>
          <Button variant="primary" disabled={saving || !board} onClick={save}>
            {saving ? pulseT("Saving") : pulseT("Save board")}
          </Button>
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!board ? <div className="card empty"> {pulseT("Loading board")} </div> : (
        <>
          {mode === "edit" && (
            <div className="grid-2" style={{ marginBottom: 16 }}>
              <section className="card">
                <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Board settings")} </h2>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="board-edit-name"> {pulseT("Name")} </label>
                  <input id="board-edit-name" className="input" value={name}
                    onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="board-edit-description"> {pulseT("Description")} </label>
                  <input id="board-edit-description" className="input" value={description}
                    onChange={(e) => setDescription(e.target.value)} />
                </div>
                <div className="field">
                  <span className="field-label"> {pulseT("Board type")} </span>
                  <CustomSelect label={pulseT("Board type")} value={type} onChange={setType} options={pulseOptions(BOARD_TYPE_OPTIONS)} />
                </div>
              </section>
              <section className="card">
                <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Share links")} </h2>
                <ShareManager endpoint={`/api/boards/${boardId}`} entityName={board.name} />
              </section>
            </div>
          )}
          <BoardEditor layout={layout} onChange={setLayout} entities={entities} range={range} />
        </>
      )}
    </>
  );
}

export function DashboardPage() {
  const [layout, setLayout] = useState<BoardLayout | null>(null);
  const [range, setRange] = useState(() => presetRange("30d"));
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ layout: BoardLayout }>("/api/dashboard").then((row) => setLayout(row.layout))
      .catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load your dashboard")));
  }, []);

  const empty = !layout?.rows?.some((row) => row.columns.some((c) => c.widget));

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Dashboard")} </h1>
          <p> {pulseT("Your home view across websites, links and pixels.")} </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <DateRangePicker value={range} onChange={setRange} />
          <Link prefetch={false} className="btn primary" href="/dashboard/edit"> {pulseT("Design")} </Link>
        </div>
      </div>
      {error && <div className="card empty"><p className="error-text">{error}</p></div>}
      {!layout && !error && <div className="card empty"> {pulseT("Loading dashboard")} </div>}
      {layout && empty && (
        <div className="card empty">
          <p> {pulseT("Your dashboard is empty. Design it with the widgets you check most.")} </p>
          <Link prefetch={false} className="btn primary" href="/dashboard/edit"> {pulseT("Design your dashboard")} </Link>
        </div>
      )}
      {layout && !empty && <BoardGrid layout={layout} range={range} />}
    </>
  );
}

export function DashboardEditorPage() {
  const router = useRouter();
  const [layout, setLayout] = useState<BoardLayout>({ rows: [] });
  const [loaded, setLoaded] = useState(false);
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [range, setRange] = useState(() => presetRange("30d"));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ layout: BoardLayout }>("/api/dashboard").then((row) => {
      setLayout(row.layout?.rows?.length ? row.layout : { rows: [{ id: "r1", columns: [{ id: "c1", width: 12, widget: null }] }] });
      setLoaded(true);
    }).catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load your dashboard")));
    loadEntities().then(setEntities).catch((err) => setError(
      pulseT("Websites, links and pixels for widgets could not be loaded: {0}", [err instanceof Error ? err.message : "the server did not answer"])));
  }, []);

  const save = async () => {
    setSaving(true); setError("");
    try {
      await api("/api/dashboard", { method: "POST", body: JSON.stringify({ layout }) });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save your dashboard"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Design dashboard")} </h1>
          <p> {pulseT("Add rows and columns, then pick a widget for each column.")} </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <DateRangePicker value={range} onChange={setRange} />
          <Button variant="outline" onClick={() => router.push("/dashboard")}> {pulseT("Cancel")} </Button>
          <Button variant="primary" disabled={saving || !loaded} onClick={save}>
            {saving ? pulseT("Saving") : pulseT("Save dashboard")}
          </Button>
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {loaded
        ? <BoardEditor layout={layout} onChange={setLayout} entities={entities} range={range} />
        : <div className="card empty"> {pulseT("Loading dashboard")} </div>}
    </>
  );
}
