"use client";

// Session 46 — Exam Fee Set › Apply fee to students.
// "All students": every student of the class owes the fee (also students added later).
// "Selected students": only the ticked students owe it. Students who already paid or were waived
// always count (shown ticked and locked). A student the fee is not applied to has no exam fee due,
// so the Due Rules (result hold, mark entry, filters) treat them as paid.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, CardContent } from "@/components/ui";
import { api } from "@/lib/api";
import { UserCheck } from "lucide-react";

interface ApplyStudent {
  user_id: number;
  student_id: string;
  name: string;
  group: string | null;
  class_roll: string | null;
  applied: boolean;
  selected: boolean;
  paid: number;
  waived: number;
  locked: boolean;
  due: number;
}

interface ApplyData {
  fee: number;
  mode: "all" | "selected";
  students: ApplyStudent[];
}

const CLASSES = ["11th", "12th"];
const fmt = (n: number) => `৳${Number(n || 0).toLocaleString()}`;

export default function ApplyFee({ year, examsByClass }: { year: string; examsByClass: Record<string, string[]> }) {
  const [cls, setCls] = useState("12th");
  const [exam, setExam] = useState("");
  const [data, setData] = useState<ApplyData | null>(null);
  const [mode, setMode] = useState<"all" | "selected">("all");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const exams = examsByClass[cls] || [];

  const load = useCallback(async () => {
    if (!exam) return;
    setLoading(true);
    setMsg(null);
    try {
      const q = new URLSearchParams({ year, class: cls, exam_name: exam });
      const r = await api.get<{ data: ApplyData }>(`/admin/exam-fees/applies?${q}`);
      setData(r.data);
      setMode(r.data.mode);
      setPicked(new Set(r.data.students.filter((s) => s.selected || s.locked).map((s) => s.user_id)));
      setDirty(false);
    } catch (e: unknown) {
      setData(null);
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed to load students" });
    } finally {
      setLoading(false);
    }
  }, [year, cls, exam]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const groups = useMemo(
    () => Array.from(new Set((data?.students || []).map((s) => s.group || "").filter(Boolean))),
    [data],
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.students || []).filter(
      (s) =>
        (group === "all" || (s.group || "") === group) &&
        (!q || s.student_id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || String(s.class_roll || "") === q),
    );
  }, [data, search, group]);

  const isTicked = (s: ApplyStudent) => s.locked || mode === "all" || picked.has(s.user_id);
  const appliedCount = (data?.students || []).filter(isTicked).length;

  const toggle = (uid: number, on: boolean) => {
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(uid);
      else n.delete(uid);
      return n;
    });
    setDirty(true);
    setMsg(null);
  };
  const setShown = (on: boolean) => {
    setPicked((p) => {
      const n = new Set(p);
      shown.forEach((s) => (on ? n.add(s.user_id) : !s.locked && n.delete(s.user_id)));
      return n;
    });
    setDirty(true);
    setMsg(null);
  };

  const save = async () => {
    if (!exam) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await api.post<{ message?: string }>("/admin/exam-fees/applies", {
        year,
        class: cls,
        exam_name: exam,
        mode,
        user_ids: mode === "selected" ? Array.from(picked) : [],
      });
      await load();
      setMsg({ ok: true, text: r.message || "Saved" });
    } catch (e: unknown) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed to save" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <UserCheck className="h-4 w-4 text-blue-900" /> Apply Fee to Students ({year})
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            Choose who must pay this exam fee. Only those students can have an exam fee due — the Due Rules
            (result hold, mark entry, filters) use this. Students who already paid are always included.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">Class</label>
            <select
              value={cls}
              onChange={(e) => { setCls(e.target.value); setExam(""); setData(null); }}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Exam</label>
            <select
              value={exam}
              onChange={(e) => { setExam(e.target.value); setData(null); }}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="">Select exam</option>
              {exams.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
        </div>

        {loading && <p className="text-sm text-gray-500">Loading students…</p>}

        {data && !loading && (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
              <span>
                Fee: <strong>{data.fee > 0 ? fmt(data.fee) : "not set"}</strong>
              </span>
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "all"} onChange={() => { setMode("all"); setDirty(true); setMsg(null); }} />
                All students of class {cls}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "selected"} onChange={() => { setMode("selected"); setDirty(true); setMsg(null); }} />
                Selected students only
              </label>
              <span className="text-gray-600">
                Applied to <strong>{appliedCount}</strong> / {data.students.length}
              </span>
            </div>

            {mode === "selected" && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ID, name or roll"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm sm:max-w-xs"
                />
                <select
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  aria-label="Group"
                >
                  <option value="all">All groups</option>
                  {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <Button variant="outline" onClick={() => setShown(true)}>Tick shown ({shown.length})</Button>
                <Button variant="outline" onClick={() => setShown(false)}>Untick shown</Button>
              </div>
            )}

            <div className="max-h-[28rem] overflow-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-100 text-left text-gray-600">
                  <tr>
                    <th className="w-10 px-3 py-2">✓</th>
                    <th className="px-3 py-2">ID</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Group</th>
                    <th className="px-3 py-2">Roll</th>
                    <th className="px-3 py-2">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {(mode === "selected" ? shown : data.students).map((s) => (
                    <tr key={s.user_id} className="border-t">
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          checked={isTicked(s)}
                          disabled={mode === "all" || s.locked}
                          title={s.locked ? "Already paid / waived — always included" : undefined}
                          onChange={(e) => toggle(s.user_id, e.target.checked)}
                        />
                      </td>
                      <td className="px-3 py-1.5 font-mono">{s.student_id}</td>
                      <td className="px-3 py-1.5">{s.name}</td>
                      <td className="px-3 py-1.5">{s.group || "-"}</td>
                      <td className="px-3 py-1.5">{s.class_roll || "-"}</td>
                      <td className="px-3 py-1.5">
                        {s.paid + s.waived > 0 ? (
                          <span className="text-green-700">{fmt(s.paid)}{s.waived > 0 ? ` + waiver ${fmt(s.waived)}` : ""}</span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={save} disabled={saving || !dirty}>
                {saving ? "Saving…" : "Save Apply List"}
              </Button>
              {dirty && <span className="text-sm text-amber-700">Not saved yet</span>}
            </div>
          </>
        )}

        {msg && (
          <div className={`rounded-lg border p-3 text-sm ${msg.ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-700"}`}>
            {msg.text}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
