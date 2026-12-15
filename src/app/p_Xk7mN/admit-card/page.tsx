"use client";

// Session 36: the Admit Card is now DESIGNED like the ID Card — the admin drags, resizes and styles every
// item (fields, photo, QR, logo, signature, text, boxes, lines, the exam routine table) in the shared
// CardDesigner (audience 'admit'). Preview, Print and Download PDF all render that one saved design.
// The old fixed layout, its field checkboxes and the colour-theme panel are replaced by the designer;
// "Reset" in the designer restores a layout like the old card.

import { useCallback, useEffect, useMemo, useState } from "react";
import jsPDF from "jspdf";
import QRCode from "qrcode";
import { PanelLayout } from "@/components/layout";
import { Button, Select, Input, Card, CardContent } from "@/components/ui";
import { useExamNames, useGroupOptions } from "@/lib/catalog";
import { api } from "@/lib/api";
import { COMPULSORY_SUBJECTS } from "@/lib/subjects";
import { Printer, Download, Palette, ChevronDown, ChevronUp } from "lucide-react";
import { CardTemplate, CardAssets, Person, RoutineRow, cardHtml, buildPrintDoc } from "@/lib/idcard";
import { drawCardPdf, loadImage, pageLayout } from "@/lib/cardPdf";
import { CardDesigner, loadAssets } from "@/components/cards/CardDesigner";
import { DesignPicker } from "@/components/designs/DesignPicker";
import { usePickedDesign } from "@/lib/designLibrary";

const ALL_GROUPS = [{ value: "", label: "All Groups" }];
const ADMIT = [{ key: "admit", label: "Admit card" }];

interface AdmitStudent {
  student_id: string;
  verify_code?: string;
  name: string;
  name_bn: string | null;
  father_name: string | null;
  mother_name: string | null;
  date_of_birth: string | null;
  registration_no: string | null;
  class: string;
  section: string | null;
  student_group: string | null;
  student_type: string | null;
  academic_session: string | null;
  class_roll: string | null;
  photo_path: string | null;
  selective_subjects?: string[] | string | null;
  optional_subject?: string | null;
}

interface RoutineEntry {
  id: number;
  exam_date: string;
  exam_time?: string | null;
  subjects: string[];
}

/** Subject name equality that tolerates spelling variants (ICT vs full name). */
const sameSubject = (a: string, b: string): boolean => {
  const norm = (x: string) =>
    x.trim().toLowerCase().replace(/\s+/g, " ").replace(/^information and communications? technology$/, "ict");
  return norm(a) === norm(b);
};

/** Student's full subject list: compulsory + selective + optional. */
const studentSubjects = (s: AdmitStudent): string[] => {
  let sel: string[] = [];
  const raw = s.selective_subjects;
  if (Array.isArray(raw)) sel = raw;
  else if (typeof raw === "string") {
    try { sel = JSON.parse(raw); } catch { sel = []; }
  }
  const list = [...COMPULSORY_SUBJECTS, ...sel];
  if (s.optional_subject) list.push(s.optional_subject);
  return list;
};

const fmtDate = (d: string) => {
  const dt = new Date(d + "T00:00:00");
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};
const dayName = (d: string) => {
  const dt = new Date(d + "T00:00:00");
  return isNaN(dt.getTime()) ? "" : dt.toLocaleDateString("en-GB", { weekday: "long" });
};

/** Title Case: "SHATHI KHATUN" -> "Shathi Khatun" (names stored in capitals fit better on the card). */
const titleCase = (v: string | null | undefined): string =>
  String(v || "").toLowerCase().replace(/(^|[\s.'-])([\p{L}])/gu, (_m, p, c) => p + c.toUpperCase());

/** This student's routine rows (only their own subjects), with paper labels from Exam Paper Selection. */
// Session 47: a routine row may hold a single paper ("English-1"); paperParent maps it to its subject.
const routineRowsFor = (s: AdmitStudent, routine: RoutineEntry[], labels: Record<string, string>, paperParent: Record<string, string> = {}): RoutineRow[] =>
  routine
    .map((r) => ({ ...r, subjects: r.subjects.filter((sub) => studentSubjects(s).some((mine) => sameSubject(mine, paperParent[sub] || sub))) }))
    .filter((r) => r.subjects.length > 0)
    .map((r) => ({
      date: fmtDate(r.exam_date),
      day: dayName(r.exam_date),
      time: r.exam_time || "-",
      subjects: r.subjects.map((sb) => labels[sb] || sb).join(", "),
    }));

/** Sample routine for the designer preview. */
const SAMPLE_ROUTINE: RoutineRow[] = [
  { date: "1 Feb 2026", day: "Sunday", time: "10:00 AM", subjects: "101 Bangla-1" },
  { date: "3 Feb 2026", day: "Tuesday", time: "10:00 AM", subjects: "107 English-1" },
  { date: "5 Feb 2026", day: "Thursday", time: "10:00 AM", subjects: "275 Information and Communications Technology" },
  { date: "8 Feb 2026", day: "Sunday", time: "2:00 PM", subjects: "174 Physics-1" },
];
const withSampleRoutine = (p: Person): Person => ({
  ...p,
  name: titleCase(p.name as string),
  father_name: titleCase(p.father_name as string),
  mother_name: titleCase(p.mother_name as string),
  __routine: SAMPLE_ROUTINE,
});

export default function AdminAdmitCardPage() {
  const EXAM_NAMES = useExamNames();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [cls, setCls] = useState("");
  const [examName, setExamName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [group, setGroup] = useState("");
  const [students, setStudents] = useState<AdmitStudent[]>([]);
  const [examLabel, setExamLabel] = useState("");
  const [qrCodes, setQrCodes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [routine, setRoutine] = useState<RoutineEntry[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [paperParent, setPaperParent] = useState<Record<string, string>>({});
  const [savedTpl, setTpl] = useState<CardTemplate | null>(null);
  // Session 59: a saved design picked for this print ("Exam design 1"), else the default design.
  const design = usePickedDesign<CardTemplate>("admit");
  const tpl: CardTemplate | null = design.picked?.data ?? savedTpl;
  const [assets, setAssets] = useState<CardAssets | null>(null);
  const [showDesigner, setShowDesigner] = useState(false);

  const years = Array.from({ length: 25 }, (_, i) => ({ value: String(2026 + i), label: String(2026 + i) }));
  const examOptions = cls ? EXAM_NAMES[cls]?.map((e) => ({ value: e, label: e })) : [];
  const groupOptions = useGroupOptions(ALL_GROUPS);

  // The saved admit card design (or the default) + logo / signature.
  const loadTemplate = useCallback(() => {
    api
      .get<{ data: { template: CardTemplate } }>("/admin/card-templates?audience=admit")
      .then((r) => setTpl(r.data.template))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load the admit card design"));
  }, []);
  useEffect(() => { loadTemplate(); }, [loadTemplate]);
  useEffect(() => {
    loadAssets().then((a) => setAssets({ ...a, logo: a.logo || "/college_logo.png" }));
  }, []);

  const handleGenerate = async () => {
    if (!cls || !examName || !year) {
      setError("Class, Exam Name, and Year are required");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res: { status: number; data: AdmitStudent[] } = await api.post("/admin/admit-card", {
        class: cls,
        // year + exam_name are REQUIRED for the server to issue each student's QR verify code (Session 134)
        year,
        exam_name: examName,
        ...(studentId && { student_id: studentId }),
        ...(group && { group }),
      });
      const list = res.data || [];
      setStudents(list);
      api
        .get<{ status: number; data: RoutineEntry[] }>(
          `/admin/exam-routines?year=${year}&class=${encodeURIComponent(cls)}&exam_name=${encodeURIComponent(examName)}`,
        )
        .then((r) => setRoutine(r.data || []))
        .catch(() => setRoutine([]));
      // Paper labels from Exam Paper Selection ("101 Bangla-1") for subjects examined on one paper.
      try {
        const pp = new URLSearchParams({ year, class: cls, exam_name: examName });
        const cfg = await api.get<{
          data: { configured: boolean; selections: { subject_id: number; paper_name?: string | null; paper_code?: string | null; subject_name?: string | null }[] };
        }>(`/admin/exam-papers?${pp}`);
        const map: Record<string, string> = {};
        const parent: Record<string, string> = {};
        if (cfg.data.configured && cfg.data.selections?.length) {
          const counts = new Map<number, number>();
          cfg.data.selections.forEach((s) => counts.set(s.subject_id, (counts.get(s.subject_id) || 0) + 1));
          cfg.data.selections.forEach((s) => {
            if (!s.subject_name || !s.paper_name) return;
            const label = s.paper_code ? `${s.paper_code} ${s.paper_name}` : s.paper_name;
            map[s.paper_name] = label; // routine row holding the paper itself
            parent[s.paper_name] = s.subject_name;
            if ((counts.get(s.subject_id) || 0) === 1) map[s.subject_name] = label;
          });
        }
        setLabels(map);
        setPaperParent(parent);
      } catch {
        setLabels({});
        setPaperParent({});
      }
      // QR per student: an OPAQUE verify code (no student id in the link — Session 134), on the public site.
      const site = (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).replace(/\/+$/, "");
      const qrMap: Record<string, string> = {};
      for (const s of list) {
        if (!s.verify_code) continue;
        qrMap[s.student_id] = await QRCode.toDataURL(`${site}/verify/?c=${encodeURIComponent(s.verify_code)}`, { width: 240, margin: 0 });
      }
      setQrCodes(qrMap);
      setExamLabel(`${examName} Examination - ${year}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load students");
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  // Each student as the "person" the design is filled with.
  const people: Person[] = useMemo(
    () =>
      students.map((s) => ({
        ...s,
        id: s.student_id,
        name: titleCase(s.name),
        father_name: titleCase(s.father_name),
        mother_name: titleCase(s.mother_name),
        exam_label: examLabel,
        exam_name: examName,
        year,
        __routine: routineRowsFor(s, routine, labels, paperParent),
      })),
    [students, examLabel, examName, year, routine, labels, paperParent],
  );

  const layout = tpl ? pageLayout(tpl) : null;

  const handlePrint = () => {
    if (!tpl || !assets || !people.length) return;
    const w = window.open("", "_blank");
    if (!w) { alert("Allow pop-ups for this site to print."); return; }
    const qrById: Record<string, string> = {};
    people.forEach((p) => { qrById[String(p.id)] = qrCodes[String(p.id)] || ""; });
    let html = buildPrintDoc(`Admit Cards - ${examLabel}`, tpl, people, "admit", assets, qrById);
    // one card under another (2 per A4 by default), page size from the design
    html = html.replace("@page { margin: 0; size: auto; }", `@page { margin: 0; size: A4 ${layout?.landscape ? "landscape" : "portrait"}; }`);
    w.document.open(); w.document.write(html); w.document.close();
  };

  const handleDownload = async () => {
    if (!tpl || !assets || !layout || !people.length) return;
    setBusy(true);
    try {
      const doc = new jsPDF({ orientation: layout.landscape ? "landscape" : "portrait", unit: "mm", format: "a4" });
      const [logo, signature] = await Promise.all([loadImage(assets.logo), loadImage(assets.signature)]);
      // The uploaded logo lives on the API host; if it can't be read (no CORS) use the site's own copy.
      const logoImg = logo || (await loadImage("/college_logo.png"));
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        const slot = i % layout.perPage;
        if (i > 0 && slot === 0) doc.addPage();
        const col = slot % layout.perRow;
        const row = Math.floor(slot / layout.perRow);
        const x = layout.margin + col * (tpl.width_mm + layout.gap);
        const y = layout.margin + row * (tpl.height_mm + layout.gap);
        const photo = p.photo_path ? await loadImage(`${assets.uploadBase}/${String(p.photo_path).replace(/^\/+/, "")}`) : null;
        drawCardPdf(doc, tpl, p, "admit", { photo, logo: logoImg, signature, qr: qrCodes[String(p.id)] || "" }, x, y);
      }
      doc.save(`admit-cards-${cls}-${examName}-${year}.pdf`);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Could not make the PDF");
    } finally {
      setBusy(false);
    }
  };

  // On-screen preview size (the card is drawn in px from its mm size).
  const previewPxPerMm = 3.4;

  return (
    <PanelLayout role="admin" title="Admit Card">
      {/* Design */}
      <Card className="mb-6">
        <CardContent className="pt-6">
          <button
            type="button"
            onClick={() => setShowDesigner((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
              <Palette className="h-4 w-4" /> Design admit card
              <span className="font-normal text-gray-500">— move, resize and style everything, like the ID card</span>
            </span>
            {showDesigner ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showDesigner && (
            <div className="mt-4 overflow-x-auto">
              <CardDesigner
                audiences={ADMIT}
                perPerson={false}
                maxCanvasPx={700}
                prepareSample={withSampleRoutine}
                onSaved={(t) => setTpl(t)}
                note="Drag an item to move it, drag a blue corner to resize, tap an empty area to deselect. + Add item adds any student or exam field, text, photo, QR, logo, signature, box, line or the exam routine table. The routine here is a sample — each card shows that student's own exam dates. Two cards fit on one A4 page at the default size."
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Generate */}
      <Card className="mb-6">
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Year" options={years} value={year} onChange={(e) => setYear(e.target.value)} />
            <Select
              label="Class"
              options={[{ value: "11th", label: "11th" }, { value: "12th", label: "12th" }]}
              value={cls}
              onChange={(e) => { setCls(e.target.value); setExamName(""); }}
              placeholder="Select Class"
            />
            <Select
              label="Exam Name"
              options={examOptions}
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder={cls ? "Select Exam" : "Select class first"}
              disabled={!cls}
            />
            <Select label="Group (Optional)" options={groupOptions} value={group} onChange={(e) => setGroup(e.target.value)} />
            <Input label="Student ID (Optional)" value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="Leave empty for all" />
          </div>
          <DesignPicker list={design.list} pickedId={design.pickedId} setPickedId={design.setPickedId}
            loaded={design.loaded} failed={design.failed}
            note="Preview, Print and Download PDF use this saved design. Choose Default design to go back." />
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={handleGenerate} disabled={loading || !cls || !examName || !year}>
              {loading ? "Loading..." : "Generate Admit Cards"}
            </Button>
            {students.length > 0 && (
              <>
                <Button variant="secondary" onClick={handleDownload} disabled={busy || !tpl}>
                  <Download className="mr-1 h-4 w-4" /> {busy ? "Making PDF..." : "Download PDF"}
                </Button>
                <Button variant="secondary" onClick={handlePrint} disabled={!tpl}>
                  <Printer className="mr-1 h-4 w-4" /> Print
                </Button>
              </>
            )}
          </div>
          {students.length > 0 && layout && (
            <p className="text-xs text-gray-500">
              {students.length} admit card(s) · {layout.perPage} per A4 {layout.landscape ? "landscape" : "portrait"} page
            </p>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </CardContent>
      </Card>

      {/* Preview — exactly the saved design, filled with each student */}
      {tpl && assets && people.length > 0 && (
        <div className="space-y-4 overflow-x-auto pb-4">
          {people.map((p) => (
            <div
              key={String(p.id)}
              className="admit-preview-card w-max"
              dangerouslySetInnerHTML={{
                __html: cardHtml(tpl, p, "admit", assets, qrCodes[String(p.id)] || "", "screen", previewPxPerMm),
              }}
            />
          ))}
        </div>
      )}
    </PanelLayout>
  );
}
