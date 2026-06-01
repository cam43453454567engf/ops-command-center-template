"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import TiptapLink from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  List,
  ListOrdered,
  ListChecks,
  Link as LinkIcon,
  Undo2,
  Redo2,
} from "lucide-react";
import { cn } from "@/lib/command-center/utils";

interface MiniEditorProps {
  content: string;
  placeholder?: string;
  onChange?: (html: string) => void;
  minHeight?: string;
  alwaysShowToolbar?: boolean;
}

export function MiniEditor({
  content,
  placeholder,
  onChange,
  minHeight = "min-h-[100px]",
  alwaysShowToolbar = false,
}: MiniEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TiptapLink.configure({
        openOnClick: true,
        HTMLAttributes: {
          class: "text-blue-400 underline cursor-pointer",
        },
      }),
      Underline,
      Placeholder.configure({
        placeholder: placeholder || "Type here...",
      }),
    ],
    content,
    onUpdate: ({ editor: ed }) => onChange?.(ed.getHTML()),
    editorProps: {
      attributes: {
        class: cn("tiptap-editor focus:outline-none", minHeight),
      },
    },
    immediatelyRender: false,
  });

  if (!editor) return null;

  const showToolbar = alwaysShowToolbar || editor.isFocused;

  const toolbarItems = [
    {
      icon: Bold,
      cmd: () => editor.chain().focus().toggleBold().run(),
      active: editor.isActive("bold"),
    },
    {
      icon: Italic,
      cmd: () => editor.chain().focus().toggleItalic().run(),
      active: editor.isActive("italic"),
    },
    {
      icon: UnderlineIcon,
      cmd: () => editor.chain().focus().toggleUnderline().run(),
      active: editor.isActive("underline"),
    },
    null,
    {
      icon: List,
      cmd: () => editor.chain().focus().toggleBulletList().run(),
      active: editor.isActive("bulletList"),
    },
    {
      icon: ListOrdered,
      cmd: () => editor.chain().focus().toggleOrderedList().run(),
      active: editor.isActive("orderedList"),
    },
    {
      icon: ListChecks,
      cmd: () => editor.chain().focus().toggleTaskList().run(),
      active: editor.isActive("taskList"),
    },
    null,
    {
      icon: LinkIcon,
      cmd: () => {
        const url = window.prompt("URL:");
        if (url) editor.chain().focus().setLink({ href: url }).run();
      },
      active: editor.isActive("link"),
    },
    null,
    {
      icon: Undo2,
      cmd: () => editor.chain().focus().undo().run(),
      active: false,
    },
    {
      icon: Redo2,
      cmd: () => editor.chain().focus().redo().run(),
      active: false,
    },
  ];

  return (
    <div>
      {showToolbar && (
        <div className="flex items-center gap-0.5 mb-2 pb-2 border-b border-border-default">
          {toolbarItems.map((item, i) =>
            item === null ? (
              <div
                key={`sep-${i}`}
                className="w-px h-3 bg-white/10 mx-0.5"
              />
            ) : (
              <button
                key={i}
                type="button"
                onClick={item.cmd}
                className={cn(
                  "p-1 rounded transition-colors",
                  item.active
                    ? "bg-white/10 text-white"
                    : "text-text-dim hover:text-gray-300"
                )}
              >
                <item.icon size={12} />
              </button>
            )
          )}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
