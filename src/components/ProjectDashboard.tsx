import { useState } from "react";
import {
  Copy,
  Film,
  FolderOpen,
  Music,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Check,
  X,
  Pencil,
  Clock,
  LayoutTemplate,
} from "lucide-react";
import { BUILT_IN_TEMPLATES } from "../lib/templates";
import { formatRulerMs } from "../lib/timeFormat";
import {
  RESOLUTION_DIMENSIONS,
  type ProjectRecord,
  type ResolutionPreset,
  type SavedTemplate,
} from "../types/karaoke";

interface ProjectDashboardProps {
  projects: ProjectRecord[];
  customTemplates: SavedTemplate[];
  onCreateProject: (resolution: ResolutionPreset, template?: SavedTemplate) => void;
  onOpenProject: (project: ProjectRecord) => void;
  onDuplicateProject: (projectId: string) => void;
  onRenameProject: (projectId: string, name: string) => void;
  onDeleteProject: (projectId: string) => void;
  onLoadDemo: (resolution: ResolutionPreset) => void;
}

const FORMAT_CHOICES: Array<{ id: ResolutionPreset; short: string; ratio: string }> = [
  { id: "1080p", short: "YouTube 1080p", ratio: "16:9" },
  { id: "4k", short: "YouTube 4K", ratio: "16:9" },
  { id: "shorts", short: "Reels / Shorts", ratio: "9:16" },
  { id: "instagram_portrait", short: "IG Feed", ratio: "4:5" },
  { id: "instagram_post", short: "IG Square", ratio: "1:1" },
];

export function ProjectDashboard({
  projects,
  customTemplates,
  onCreateProject,
  onOpenProject,
  onDuplicateProject,
  onRenameProject,
  onDeleteProject,
  onLoadDemo,
}: ProjectDashboardProps) {
  const [selectedFormat, setSelectedFormat] = useState<ResolutionPreset>("1080p");
  const [query, setQuery] = useState("");
  const [activeSection, setActiveSection] = useState<"projects" | "templates">("projects");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const allTemplates = [...customTemplates, ...BUILT_IN_TEMPLATES];
  const filteredProjects = projects
    .filter((p) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.songTitle.toLowerCase().includes(q) ||
        p.songArtist.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.lastModified - a.lastModified);

  const filteredTemplates = allTemplates.filter((t) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q)
    );
  });

  const formatDate = (ms: number) => {
    const d = new Date(ms);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0D0F15] text-[#F8FAFC]">
      {/* Compact Header */}
      <header className="h-14 shrink-0 px-5 border-b border-[#303442] bg-[#191C25] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-md bg-[#8B5CF6] flex items-center justify-center shrink-0">
            <Film className="w-4 h-4 text-white" strokeWidth={2} />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-[#F8FAFC]">
              Cadence Studio
            </div>
            <div className="text-[11px] text-[#A1A1AA]">Karaoke Video Production</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative hidden sm:block">
            <Search className="w-3.5 h-3.5 text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects or templates"
              className="w-60 h-8 pl-8 pr-3 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] placeholder:text-[#A1A1AA]/70 focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <button
            type="button"
            onClick={() => onLoadDemo(selectedFormat)}
            className="h-8 px-3 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Music className="w-3.5 h-3.5 text-[#34D399]" />
            Open Demo
          </button>
          <button
            type="button"
            onClick={() => onCreateProject(selectedFormat)}
            className="h-8 px-3.5 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Compact Sidebar */}
        <aside className="w-52 shrink-0 border-r border-[#303442] bg-[#191C25] p-3 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setActiveSection("projects")}
            className={`w-full h-9 px-3 rounded-md text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              activeSection === "projects"
                ? "bg-[#292D3B] text-[#F8FAFC] border border-[#303442]"
                : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] border border-transparent"
            }`}
          >
            <span className="flex items-center gap-2">
              <FolderOpen className="w-3.5 h-3.5" />
              Recent Projects
            </span>
            <span className="text-[10px] font-mono text-[#A1A1AA]">{projects.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection("templates")}
            className={`w-full h-9 px-3 rounded-md text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
              activeSection === "templates"
                ? "bg-[#292D3B] text-[#F8FAFC] border border-[#303442]"
                : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] border border-transparent"
            }`}
          >
            <span className="flex items-center gap-2">
              <LayoutTemplate className="w-3.5 h-3.5" />
              Template Gallery
            </span>
            <span className="text-[10px] font-mono text-[#A1A1AA]">{allTemplates.length}</span>
          </button>

          <div className="mt-5 pt-4 border-t border-[#303442]">
            <div className="px-2 mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Target Format
            </div>
            <div className="flex flex-col gap-1">
              {FORMAT_CHOICES.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSelectedFormat(fmt.id)}
                  className={`w-full px-2.5 py-1.5 rounded-md text-left text-xs flex items-center justify-between cursor-pointer transition-colors ${
                    selectedFormat === fmt.id
                      ? "bg-[#8B5CF6]/15 text-[#A78BFA] border border-[#8B5CF6]/40"
                      : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] border border-transparent"
                  }`}
                >
                  <span>{fmt.short}</span>
                  <span className="font-mono text-[10px] opacity-80">{fmt.ratio}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-auto px-2 py-2.5 rounded-md bg-[#222632] border border-[#303442] text-[11px] text-[#A1A1AA] leading-relaxed">
            Project edits, lyrics, and styles autosave locally in your browser. Re-attach MP3 files when reopening a saved project.
          </div>
        </aside>

        {/* Scrollable Grid */}
        <main className="flex-1 min-w-0 overflow-y-auto p-6">
          {/* Quick Start Strip */}
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#303442]">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#F8FAFC]">
                {activeSection === "projects" ? "Projects" : "Karaoke Templates"}
              </h1>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                {activeSection === "projects"
                  ? `Create in ${RESOLUTION_DIMENSIONS[selectedFormat].label} (${RESOLUTION_DIMENSIONS[selectedFormat].tag}) or resume a recent edit.`
                  : "Pick a starting aesthetic. Every font, color, highlight, and effect remains fully editable."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCreateProject(selectedFormat)}
                className="h-8 px-3 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#A78BFA]" />
                Blank {RESOLUTION_DIMENSIONS[selectedFormat].aspect}
              </button>
            </div>
          </div>

          {activeSection === "projects" ? (
            filteredProjects.length === 0 ? (
              <div className="py-16 px-6 rounded-lg bg-[#191C25] border border-[#303442] text-center max-w-xl mx-auto">
                <div className="w-10 h-10 rounded-lg bg-[#222632] border border-[#303442] mx-auto mb-3 flex items-center justify-center">
                  <Film className="w-5 h-5 text-[#A78BFA]" />
                </div>
                <h2 className="text-sm font-semibold text-[#F8FAFC]">
                  {query.trim() ? "No matching projects" : "Start your first karaoke video"}
                </h2>
                <p className="text-xs text-[#A1A1AA] mt-1 mb-5">
                  Open the included stereo demo track to test separation and real-time highlighting, or start a blank timeline.
                </p>
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onLoadDemo(selectedFormat)}
                    className="h-8 px-3.5 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Load Demo Track
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateProject(selectedFormat)}
                    className="h-8 px-3.5 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] cursor-pointer"
                  >
                    Blank Project
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredProjects.map((project) => {
                  const isDeleting = confirmDeleteId === project.id;
                  const isRenaming = renamingId === project.id;
                  return (
                    <div
                      key={project.id}
                      className="group rounded-lg bg-[#191C25] border border-[#303442] hover:border-[#8B5CF6]/60 overflow-hidden flex flex-col transition-colors"
                    >
                      {/* Thumbnail */}
                      <button
                        type="button"
                        onClick={() => onOpenProject(project)}
                        className="relative h-32 w-full overflow-hidden bg-[#0D0F15] cursor-pointer text-left"
                      >
                        {project.thumbnailSrc ? (
                          <img
                            src={project.thumbnailSrc}
                            alt={project.name}
                            className="w-full h-full object-cover opacity-65 group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div
                            className="w-full h-full"
                            style={{
                              background: `linear-gradient(135deg, #0D0F15, ${project.accentColor}2e 65%, #191C25)`,
                            }}
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#191C25] via-transparent to-transparent" />
                        <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-[#0D0F15]/80 border border-[#303442] text-[10px] font-mono text-[#F8FAFC]">
                          {project.aspect}
                        </div>
                        <div
                          className={`absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                            project.status === "exported"
                              ? "bg-[#34D399]/15 border-[#34D399]/40 text-[#34D399]"
                              : "bg-[#222632]/90 border-[#303442] text-[#A1A1AA]"
                          }`}
                        >
                          {project.status === "exported" ? "Exported" : "Draft"}
                        </div>
                        <div className="absolute bottom-2 left-2.5 right-2.5 text-[11px] font-medium text-[#F8FAFC] truncate">
                          {project.songTitle || "Untitled Song"}
                        </div>
                      </button>

                      {/* Metadata & Actions */}
                      <div className="p-3 flex flex-col gap-2.5">
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (renameDraft.trim()) onRenameProject(project.id, renameDraft.trim());
                              setRenamingId(null);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="flex-1 min-w-0 h-7 px-2 rounded bg-[#222632] border border-[#8B5CF6] text-xs text-[#F8FAFC] focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save name"
                              className="w-7 h-7 rounded bg-[#8B5CF6] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel rename"
                              onClick={() => setRenamingId(null)}
                              className="w-7 h-7 rounded bg-[#222632] text-[#A1A1AA] flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div>
                            <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                              {project.name}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-[#A1A1AA] mt-1 font-mono">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {project.durationMs > 0 ? formatRulerMs(project.durationMs) : "00:00"}
                              </span>
                              <span>·</span>
                              <span>{formatDate(project.lastModified)}</span>
                            </div>
                          </div>
                        )}

                        {isDeleting ? (
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#303442]">
                            <span className="text-[11px] text-[#FB7185] font-medium">Delete project?</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteProject(project.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="h-6 px-2 rounded bg-[#FB7185] text-[#0D0F15] text-[10px] font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-6 px-2 rounded bg-[#222632] text-[#A1A1AA] text-[10px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between pt-2 border-t border-[#303442]">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className="h-6 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] text-[11px] font-medium text-[#F8FAFC] cursor-pointer"
                            >
                              Open
                            </button>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                title="Rename"
                                onClick={() => {
                                  setRenamingId(project.id);
                                  setRenameDraft(project.name);
                                }}
                                className="w-6 h-6 rounded hover:bg-[#292D3B] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Duplicate"
                                onClick={() => onDuplicateProject(project.id)}
                                className="w-6 h-6 rounded hover:bg-[#292D3B] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Delete"
                                onClick={() => setConfirmDeleteId(project.id)}
                                className="w-6 h-6 rounded hover:bg-[#FB7185]/20 text-[#A1A1AA] hover:text-[#FB7185] flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onCreateProject(tpl.recommendedAspect || selectedFormat, tpl)}
                  className="group rounded-lg bg-[#191C25] border border-[#303442] hover:border-[#8B5CF6] overflow-hidden text-left cursor-pointer transition-colors"
                >
                  <div
                    className="h-28 w-full flex flex-col items-center justify-center px-4 text-center relative"
                    style={{ background: tpl.bgPreview }}
                  >
                    <span
                      className="text-base font-bold tracking-tight"
                      style={{
                        color: tpl.accent,
                        fontFamily: `"${tpl.stylePatch.fontFamily || "Inter"}", sans-serif`,
                      }}
                    >
                      {tpl.sampleLine}
                    </span>
                    <span className="mt-1 text-[10px] text-[#A1A1AA]">
                      {tpl.isCustom ? "Saved Template" : tpl.category}
                    </span>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-[#F8FAFC] truncate">{tpl.name}</div>
                      <span className="text-[10px] font-mono text-[#A1A1AA]">
                        {tpl.recommendedAspect ? RESOLUTION_DIMENSIONS[tpl.recommendedAspect].aspect : "16:9"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#A1A1AA] mt-1 line-clamp-2">{tpl.description}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
