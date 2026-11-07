import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

type MarkdownProps = {
  markdown: string;
};

const COMPONENTS: Components = {
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline" />
  ),
  pre: ({ node: _node, ...props }) => (
    <pre
      {...props}
      className="my-3 overflow-x-auto rounded-lg border border-border bg-muted p-3 font-mono text-[12.5px] leading-relaxed"
    />
  ),
  code: ({ node: _node, className, ...props }) =>
    className ? (
      <code {...props} className={className} />
    ) : (
      <code {...props} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]" />
    ),
  ul: ({ node: _node, ...props }) => <ul {...props} className="my-2 list-disc space-y-1 pl-5" />,
  ol: ({ node: _node, ...props }) => <ol {...props} className="my-2 list-decimal space-y-1 pl-5" />,
  p: ({ node: _node, ...props }) => <p {...props} className="my-2 first:mt-0 last:mb-0" />,
  h1: ({ node: _node, ...props }) => <h1 {...props} className="mt-4 mb-2 text-lg font-semibold" />,
  h2: ({ node: _node, ...props }) => <h2 {...props} className="mt-4 mb-2 text-base font-semibold" />,
  h3: ({ node: _node, ...props }) => <h3 {...props} className="mt-3 mb-1.5 text-sm font-semibold" />,
  blockquote: ({ node: _node, ...props }) => (
    <blockquote {...props} className="my-2 border-l-2 border-border pl-3 text-muted-foreground" />
  ),
  table: ({ node: _node, ...props }) => (
    <div className="my-3 overflow-x-auto">
      <table {...props} className="w-full border-collapse text-sm" />
    </div>
  ),
  th: ({ node: _node, ...props }) => (
    <th {...props} className="border border-border bg-muted px-2 py-1 text-left font-medium" />
  ),
  td: ({ node: _node, ...props }) => <td {...props} className="border border-border px-2 py-1 align-top" />,
  hr: ({ node: _node, ...props }) => <hr {...props} className="my-4 border-border" />,
};

export function Markdown({ markdown }: MarkdownProps) {
  return (
    <div data-testid="Markdown" className="text-[14.5px] leading-relaxed break-words text-foreground">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
