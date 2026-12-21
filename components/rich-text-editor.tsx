"use client";
import { useEffect } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Italic, Underline, Strikethrough, List, ListOrdered, Undo2, Redo2 } from "lucide-react";
import { plainTextDocument, type RichDocument } from "@/lib/task-rich-text.mjs";
import { Button } from "./ui/button";
import { richTextClasses } from "./rich-text-view";
import { cn } from "@/lib/utils";
export function RichTextEditor({ label = "Description", id, doc, text, disabled, onChange, "aria-describedby": describedBy }: { label?: string; id?: string; doc: RichDocument | null; text: string; disabled?: boolean; onChange: (doc: RichDocument, text: string) => void; "aria-describedby"?: string }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ blockquote: false, codeBlock: false, code: false, heading: false, horizontalRule: false, link: false })],
    content: doc || plainTextDocument(text), immediatelyRender: false, editable: !disabled,
    editorProps: { attributes: { id: id || "task-description", role: "textbox", "aria-label": label, "aria-multiline": "true", ...(describedBy ? { "aria-describedby": describedBy } : {}), class: cn("min-h-28 max-h-64 overflow-y-auto p-3 outline-none", richTextClasses) } },
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichDocument, editor.getText({ blockSeparator: "\n" })),
  });
  useEffect(() => { editor?.setEditable(!disabled,false); }, [editor, disabled]);
  const active = useEditorState({ editor, selector: ({ editor }) => ({ bold: editor?.isActive("bold"), italic: editor?.isActive("italic"), underline: editor?.isActive("underline"), strike: editor?.isActive("strike"), bulletList: editor?.isActive("bulletList"), orderedList: editor?.isActive("orderedList") }) });
  return <div className="overflow-hidden rounded-md border border-input bg-background text-foreground focus-within:ring-2 focus-within:ring-ring/50 dark:bg-input/30">
    <div role="toolbar" aria-label={label+" formatting"} className="flex flex-wrap gap-0.5 border-b border-border bg-muted/50 p-1">
      {([{ key: "bold", label: "Bold", icon: Bold, action: () => editor?.chain().focus().toggleBold().run() }, { key: "italic", label: "Italic", icon: Italic, action: () => editor?.chain().focus().toggleItalic().run() }, { key: "underline", label: "Underline", icon: Underline, action: () => editor?.chain().focus().toggleUnderline().run() }, { key: "strike", label: "Strikethrough", icon: Strikethrough, action: () => editor?.chain().focus().toggleStrike().run() }, { key: "bulletList", label: "Bulleted list", icon: List, action: () => editor?.chain().focus().toggleBulletList().run() }, { key: "orderedList", label: "Numbered list", icon: ListOrdered, action: () => editor?.chain().focus().toggleOrderedList().run() }] as const).map(item => <Button key={item.key} type="button" variant={active?.[item.key] ? "secondary" : "ghost"} size="icon-sm" aria-label={item.label} title={item.label} aria-pressed={!!active?.[item.key]} disabled={disabled || !editor} onClick={item.action}><item.icon aria-hidden="true" /></Button>)}
      <Button type="button" variant="ghost" size="icon-sm" aria-label={"Undo "+label.toLowerCase()+" edit"} title={"Undo "+label.toLowerCase()+" edit"} disabled={disabled || !editor} onClick={() => editor?.chain().focus().undo().run()}><Undo2 aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={"Redo "+label.toLowerCase()+" edit"} title={"Redo "+label.toLowerCase()+" edit"} disabled={disabled || !editor} onClick={() => editor?.chain().focus().redo().run()}><Redo2 aria-hidden="true" /></Button>
    </div>
    {editor ? <EditorContent editor={editor} /> : <p className="min-h-28 p-3 text-sm text-muted-foreground">Loading editor…</p>}
  </div>;
}
