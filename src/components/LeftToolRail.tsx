import {
  AlignLeft,
  BadgeCheck,
  FolderOpen,
  Image as ImageIcon,
  LayoutTemplate,
  Music2,
  Settings,
  Sparkles,
  Type,
} from "lucide-react";
import type { LeftToolId } from "../types/karaoke";

interface LeftToolRailProps {
  activeTool: LeftToolId;
  isPanelOpen: boolean;
  onSelectTool: (tool: LeftToolId) => void;
}

const TOOLS: Array<{ id: LeftToolId; label: string; icon: typeof FolderOpen }> = [
  { id: "media", label: "Media", icon: FolderOpen },
  { id: "audio", label: "Audio", icon: Music2 },
  { id: "lyrics", label: "Lyrics", icon: AlignLeft },
  { id: "text", label: "Text", icon: Type },
  { id: "templates", label: "Templates", icon: LayoutTemplate },
  { id: "backgrounds", label: "BG", icon: ImageIcon },
  { id: "effects", label: "Effects", icon: Sparkles },
  { id: "branding", label: "Brand", icon: BadgeCheck },
  { id: "settings", label: "Settings", icon: Settings },
];

export function LeftToolRail({
  activeTool,
  isPanelOpen,
  onSelectTool,
}: LeftToolRailProps) {
  return (
    <nav
      aria-label="Studio tools"
      className="w-14 shrink-0 bg-[#191C25] border-r border-[#303442] flex flex-col items-center py-2 gap-1 select-none overflow-y-auto"
    >
      {TOOLS.map(({ id, label, icon: Icon }) => {
        const active = isPanelOpen && activeTool === id;
        return (
          <button
            key={id}
            type="button"
            title={label}
            onClick={() => onSelectTool(id)}
            className={`w-11 h-11 rounded-md flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer relative ${
              active
                ? "bg-[#8B5CF6]/20 text-[#A78BFA]"
                : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632]"
            }`}
          >
            {active && (
              <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-[#8B5CF6]" />
            )}
            <Icon className="w-4 h-4" strokeWidth={active ? 2 : 1.75} />
            <span className="text-[9px] font-medium leading-none">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
