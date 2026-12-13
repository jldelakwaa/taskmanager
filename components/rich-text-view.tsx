import { Fragment, type ReactNode } from "react";
import type { RichNode, RichDocument } from "@/lib/task-rich-text.mjs";
export const richTextClasses = "text-sm leading-relaxed wrap-anywhere [&_p]:min-h-5 [&_p+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1";
export function RichTextView({ doc, text }: { doc?: RichDocument | null; text: string }) {
  function render(node: RichNode, key: number): ReactNode {
    if (node.type === "text") {
      let content: ReactNode = node.text || "";
      for (const mark of node.marks || []) {
        if (mark.type === "bold") content = <strong>{content}</strong>;
        if (mark.type === "italic") content = <em>{content}</em>;
        if (mark.type === "underline") content = <u>{content}</u>;
        if (mark.type === "strike") content = <s>{content}</s>;
      }
      return <Fragment key={key}>{content}</Fragment>;
    }
    const children = (node.content || []).map(render);
    if (node.type === "hardBreak") return <br key={key} />;
    if (node.type === "paragraph") return <p key={key}>{children}</p>;
    if (node.type === "bulletList") return <ul key={key}>{children}</ul>;
    if (node.type === "orderedList") return <ol key={key} start={node.attrs?.start}>{children}</ol>;
    if (node.type === "listItem") return <li key={key}>{children}</li>;
    return <Fragment key={key}>{children}</Fragment>;
  }
  return <div className={richTextClasses}>{doc ? render(doc, 0) : <p className="whitespace-pre-wrap">{text || "No description."}</p>}</div>;
}
